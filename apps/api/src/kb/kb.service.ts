import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { ArticleDto, ArticleStatus, ArticleSummaryDto } from '@supportdesk/shared';
import { isValidObjectId, type Model, type QueryFilter } from 'mongoose';
import { Role } from '../generated/prisma/enums';
import type { MembershipContext } from '../organizations/membership.guard';
import { PrismaService } from '../prisma/prisma.service';
import { Article, type ArticleDocument } from './article.schema';
import { CreateArticleDto, ListArticlesQueryDto, UpdateArticleDto } from './dto/article.dto';
import { KbCache } from './kb-cache';

const LIST_LIMIT = 100;
const EXCERPT_LENGTH = 200;

/**
 * Tenant-scoped knowledge base. organizationId always comes from the caller's
 * membership; customers only ever see PUBLISHED articles. Only published
 * content is cached, so drafts never reach Redis.
 */
@Injectable()
export class KbService {
  constructor(
    @InjectModel(Article.name) private readonly articles: Model<Article>,
    private readonly cache: KbCache,
    private readonly prisma: PrismaService,
  ) {}

  async list(ctx: MembershipContext, query: ListArticlesQueryDto): Promise<ArticleSummaryDto[]> {
    const status: ArticleStatus | undefined = ctx.role === Role.CUSTOMER ? 'PUBLISHED' : query.status;
    const cacheable = status === 'PUBLISHED' && !query.q;
    if (cacheable) {
      const cached = await this.cache.getList(ctx.organizationId);
      if (cached) return cached;
    }

    const filter: QueryFilter<Article> = { organizationId: ctx.organizationId };
    if (status) filter.status = status;
    if (query.q) filter.$text = { $search: query.q };
    const docs = await this.articles
      .find(filter, query.q ? { score: { $meta: 'textScore' } } : undefined)
      .sort(query.q ? { score: { $meta: 'textScore' } } : { updatedAt: -1 })
      .limit(LIST_LIMIT)
      .exec();
    const items = docs.map(toSummary);
    if (cacheable) await this.cache.setList(ctx.organizationId, items);
    return items;
  }

  async findOne(ctx: MembershipContext, articleId: string): Promise<ArticleDto> {
    const cached = await this.cache.getArticle(ctx.organizationId, articleId);
    // Only published articles are cached, so cached entries are visible to every member.
    if (cached) return cached;

    const article = toDto(await this.findInOrg(ctx, articleId));
    if (article.status === 'PUBLISHED') await this.cache.setArticle(ctx.organizationId, article);
    else if (ctx.role === Role.CUSTOMER) throw new NotFoundException('Article not found');
    return article;
  }

  async create(ctx: MembershipContext, dto: CreateArticleDto): Promise<ArticleDto> {
    const author = await this.prisma.user.findUniqueOrThrow({ where: { id: ctx.userId }, select: { name: true } });
    const doc = await this.articles.create({
      organizationId: ctx.organizationId,
      title: dto.title,
      body: dto.body,
      tags: normalizeTags(dto.tags),
      status: dto.status ?? 'DRAFT',
      authorUserId: ctx.userId,
      authorName: author.name,
    });
    await this.cache.invalidate(ctx.organizationId, doc.id);
    return toDto(doc);
  }

  async update(ctx: MembershipContext, articleId: string, dto: UpdateArticleDto): Promise<ArticleDto> {
    const doc = await this.findInOrg(ctx, articleId);
    if (dto.title !== undefined) doc.title = dto.title;
    if (dto.body !== undefined) doc.body = dto.body;
    if (dto.tags !== undefined) doc.tags = normalizeTags(dto.tags);
    if (dto.status !== undefined) doc.status = dto.status;
    await doc.save();
    await this.cache.invalidate(ctx.organizationId, doc.id);
    return toDto(doc);
  }

  async remove(ctx: MembershipContext, articleId: string): Promise<void> {
    if (!isValidObjectId(articleId)) throw new NotFoundException('Article not found');
    const { deletedCount } = await this.articles
      .deleteOne({ _id: articleId, organizationId: ctx.organizationId })
      .exec();
    if (deletedCount === 0) throw new NotFoundException('Article not found');
    await this.cache.invalidate(ctx.organizationId, articleId);
  }

  /** 404 for malformed ids, other tenants' articles and missing ones alike. */
  private async findInOrg(ctx: MembershipContext, articleId: string): Promise<ArticleDocument> {
    if (!isValidObjectId(articleId)) throw new NotFoundException('Article not found');
    const doc = await this.articles.findOne({ _id: articleId, organizationId: ctx.organizationId }).exec();
    if (!doc) throw new NotFoundException('Article not found');
    return doc;
  }
}

function normalizeTags(tags: string[] | undefined): string[] {
  return [...new Set((tags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean))];
}

function toDto(doc: ArticleDocument): ArticleDto {
  return {
    id: doc.id as string,
    title: doc.title,
    body: doc.body,
    tags: doc.tags,
    status: doc.status,
    authorName: doc.authorName,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

function toSummary(doc: ArticleDocument): ArticleSummaryDto {
  const body = doc.body.replace(/\s+/g, ' ').trim();
  return {
    id: doc.id as string,
    title: doc.title,
    excerpt: body.length > EXCERPT_LENGTH ? `${body.slice(0, EXCERPT_LENGTH)}…` : body,
    tags: doc.tags,
    status: doc.status,
    authorName: doc.authorName,
    updatedAt: doc.updatedAt.toISOString(),
  };
}

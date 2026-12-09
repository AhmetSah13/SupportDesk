import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { ArticleDto, ArticleSummaryDto } from '@supportdesk/shared';
import { Role } from '../generated/prisma/enums';
import { CurrentMembership, MembershipContext, OrgMembershipGuard, OrgRoles } from '../organizations/membership.guard';
import { CreateArticleDto, ListArticlesQueryDto, UpdateArticleDto } from './dto/article.dto';
import { KbService } from './kb.service';

/** Knowledge base. All members read published articles; staff manage drafts and content. */
@ApiTags('knowledge-base')
@ApiBearerAuth()
@UseGuards(OrgMembershipGuard)
@Controller('organizations/:orgId/kb/articles')
export class KbController {
  constructor(private readonly kb: KbService) {}

  @Get()
  list(
    @Param('orgId') _orgId: string,
    @CurrentMembership() ctx: MembershipContext,
    @Query() query: ListArticlesQueryDto,
  ): Promise<ArticleSummaryDto[]> {
    return this.kb.list(ctx, query);
  }

  @Get(':articleId')
  findOne(
    @Param('orgId') _orgId: string,
    @Param('articleId') articleId: string,
    @CurrentMembership() ctx: MembershipContext,
  ): Promise<ArticleDto> {
    return this.kb.findOne(ctx, articleId);
  }

  @Post()
  @OrgRoles(Role.OWNER, Role.ADMIN, Role.AGENT)
  create(
    @Param('orgId') _orgId: string,
    @CurrentMembership() ctx: MembershipContext,
    @Body() dto: CreateArticleDto,
  ): Promise<ArticleDto> {
    return this.kb.create(ctx, dto);
  }

  @Patch(':articleId')
  @OrgRoles(Role.OWNER, Role.ADMIN, Role.AGENT)
  update(
    @Param('orgId') _orgId: string,
    @Param('articleId') articleId: string,
    @CurrentMembership() ctx: MembershipContext,
    @Body() dto: UpdateArticleDto,
  ): Promise<ArticleDto> {
    return this.kb.update(ctx, articleId, dto);
  }

  @Delete(':articleId')
  @HttpCode(204)
  @OrgRoles(Role.OWNER, Role.ADMIN, Role.AGENT)
  remove(
    @Param('orgId') _orgId: string,
    @Param('articleId') articleId: string,
    @CurrentMembership() ctx: MembershipContext,
  ): Promise<void> {
    return this.kb.remove(ctx, articleId);
  }
}

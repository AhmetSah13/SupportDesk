import { Inject, Injectable, Logger } from '@nestjs/common';
import type { ArticleDto, ArticleSummaryDto } from '@supportdesk/shared';
import type { Redis } from 'ioredis';
import { REDIS } from '../redis/redis.constants';

const CACHE_TTL_SECONDS = 300;

interface Cached<T> {
  organizationId: string;
  value: T;
}

/**
 * Redis cache for PUBLISHED knowledge base content only. Keys always embed the
 * organization id from the caller's membership, and every entry also stores
 * that id and is re-checked on read, so a key mix-up can never serve another
 * tenant's data. Redis failures fall back to MongoDB.
 */
@Injectable()
export class KbCache {
  private readonly logger = new Logger(KbCache.name);

  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  static listKey = (orgId: string) => `sd:kb:${orgId}:published`;
  static articleKey = (orgId: string, articleId: string) => `sd:kb:${orgId}:article:${articleId}`;

  getList(orgId: string): Promise<ArticleSummaryDto[] | null> {
    return this.read(orgId, KbCache.listKey(orgId));
  }

  setList(orgId: string, items: ArticleSummaryDto[]): Promise<void> {
    return this.write(orgId, KbCache.listKey(orgId), items);
  }

  getArticle(orgId: string, articleId: string): Promise<ArticleDto | null> {
    return this.read(orgId, KbCache.articleKey(orgId, articleId));
  }

  setArticle(orgId: string, article: ArticleDto): Promise<void> {
    return this.write(orgId, KbCache.articleKey(orgId, article.id), article);
  }

  /** Called after every article write: drops the list and the article entry. */
  async invalidate(orgId: string, articleId: string): Promise<void> {
    try {
      await this.redis.del(KbCache.listKey(orgId), KbCache.articleKey(orgId, articleId));
    } catch (error) {
      this.logger.warn(`KB cache invalidation failed for org ${orgId}: ${(error as Error).message}`);
    }
  }

  private async read<T>(orgId: string, key: string): Promise<T | null> {
    try {
      const raw = await this.redis.get(key);
      if (!raw) return null;
      const entry = JSON.parse(raw) as Cached<T>;
      return entry.organizationId === orgId ? entry.value : null;
    } catch (error) {
      this.logger.warn(`KB cache read failed: ${(error as Error).message}`);
      return null;
    }
  }

  private async write<T>(orgId: string, key: string, value: T): Promise<void> {
    try {
      const entry: Cached<T> = { organizationId: orgId, value };
      await this.redis.set(key, JSON.stringify(entry), 'EX', CACHE_TTL_SECONDS);
    } catch (error) {
      this.logger.warn(`KB cache write failed: ${(error as Error).message}`);
    }
  }
}

import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { ARTICLE_STATUSES, type ArticleStatus } from '@supportdesk/shared';
import type { HydratedDocument } from 'mongoose';

/**
 * Knowledge base article stored in MongoDB. organizationId is the tenant key
 * (the Postgres organization id) and is part of every query and index.
 */
@Schema({ collection: 'kb_articles', timestamps: true })
export class Article {
  @Prop({ required: true })
  organizationId!: string;

  @Prop({ required: true, trim: true, maxlength: 200 })
  title!: string;

  @Prop({ required: true, maxlength: 50_000 })
  body!: string;

  @Prop({ type: [String], default: [] })
  tags!: string[];

  @Prop({ required: true, enum: ARTICLE_STATUSES, default: 'DRAFT' })
  status!: ArticleStatus;

  @Prop({ required: true })
  authorUserId!: string;

  @Prop({ required: true })
  authorName!: string;

  createdAt!: Date;
  updatedAt!: Date;
}

export type ArticleDocument = HydratedDocument<Article>;
export const ArticleSchema = SchemaFactory.createForClass(Article);

ArticleSchema.index({ organizationId: 1, status: 1, updatedAt: -1 });
// Compound text index with an equality prefix: MongoDB only allows $text queries
// on it together with an organizationId equality match, so search cannot span tenants.
ArticleSchema.index(
  { organizationId: 1, title: 'text', body: 'text', tags: 'text' },
  { name: 'org_text_search', weights: { title: 5, tags: 3, body: 1 } },
);

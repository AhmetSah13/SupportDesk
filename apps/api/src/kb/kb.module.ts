import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { OrganizationsModule } from '../organizations/organizations.module';
import { Article, ArticleSchema } from './article.schema';
import { KbCache } from './kb-cache';
import { KbController } from './kb.controller';
import { KbService } from './kb.service';

@Module({
  imports: [OrganizationsModule, MongooseModule.forFeature([{ name: Article.name, schema: ArticleSchema }])],
  controllers: [KbController],
  providers: [KbService, KbCache],
})
export class KbModule {}

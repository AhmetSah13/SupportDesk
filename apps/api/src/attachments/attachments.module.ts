import { Module } from '@nestjs/common';
import { OrganizationsModule } from '../organizations/organizations.module';
import { AttachmentsController } from './attachments.controller';
import { AttachmentsService } from './attachments.service';
import { StorageService } from './storage.service';

@Module({
  imports: [OrganizationsModule],
  controllers: [AttachmentsController],
  providers: [AttachmentsService, StorageService],
})
export class AttachmentsModule {}

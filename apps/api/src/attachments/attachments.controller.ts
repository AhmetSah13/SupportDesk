import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Res,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { MAX_ATTACHMENT_BYTES, type AttachmentDto } from '@supportdesk/shared';
import type { Response } from 'express';
import { CurrentMembership, MembershipContext, OrgMembershipGuard } from '../organizations/membership.guard';
import { AttachmentsService } from './attachments.service';

@ApiTags('attachments')
@ApiBearerAuth()
@UseGuards(OrgMembershipGuard)
@Controller('organizations/:orgId/tickets/:ticketId/attachments')
export class AttachmentsController {
  constructor(private readonly attachments: AttachmentsService) {}

  @Get()
  list(
    @Param('orgId') _orgId: string,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @CurrentMembership() ctx: MembershipContext,
  ): Promise<AttachmentDto[]> {
    return this.attachments.list(ctx, ticketId);
  }

  /** Multipart upload (field "file"); in-memory, limited to one file of MAX_ATTACHMENT_BYTES. */
  @Post()
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', properties: { file: { type: 'string', format: 'binary' } } } })
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_ATTACHMENT_BYTES, files: 1, fields: 0 } }))
  upload(
    @Param('orgId') _orgId: string,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @CurrentMembership() ctx: MembershipContext,
    @UploadedFile() file: Express.Multer.File | undefined,
  ): Promise<AttachmentDto> {
    return this.attachments.upload(ctx, ticketId, file);
  }

  @Get(':attachmentId/download')
  async download(
    @Param('orgId') _orgId: string,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @Param('attachmentId', ParseUUIDPipe) attachmentId: string,
    @CurrentMembership() ctx: MembershipContext,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const file = await this.attachments.download(ctx, ticketId, attachmentId);
    // Always a download (never rendered inline), never cached by shared caches.
    res.setHeader('Cache-Control', 'private, no-store');
    return new StreamableFile(file.stream, {
      type: file.contentType,
      length: file.size,
      disposition: `attachment; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
    });
  }

  @Delete(':attachmentId')
  @HttpCode(204)
  remove(
    @Param('orgId') _orgId: string,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @Param('attachmentId', ParseUUIDPipe) attachmentId: string,
    @CurrentMembership() ctx: MembershipContext,
  ): Promise<void> {
    return this.attachments.remove(ctx, ticketId, attachmentId);
  }
}

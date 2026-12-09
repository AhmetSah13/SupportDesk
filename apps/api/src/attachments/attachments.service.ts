import { ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { AttachmentDto } from '@supportdesk/shared';
import { randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';
import { memberSelect } from '../common/selects';
import { Role } from '../generated/prisma/enums';
import type { MembershipContext } from '../organizations/membership.guard';
import { PrismaService } from '../prisma/prisma.service';
import { visibleTicketsWhere } from '../tickets/ticket-visibility';
import { validateUpload } from './file-validation';
import { StorageService } from './storage.service';

const attachmentSelect = {
  id: true,
  fileName: true,
  contentType: true,
  size: true,
  createdAt: true,
  uploader: { select: memberSelect },
} as const;

const MANAGER_ROLES: Role[] = [Role.OWNER, Role.ADMIN];

/**
 * Ticket attachments. Access follows ticket visibility (tenant + customer
 * ownership); metadata lives in Postgres with tenant-safe composite FKs and the
 * object key is server-generated under the organization and ticket.
 */
@Injectable()
export class AttachmentsService {
  private readonly logger = new Logger(AttachmentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  async list(ctx: MembershipContext, ticketId: string): Promise<AttachmentDto[]> {
    await this.assertTicketVisible(ctx, ticketId);
    const rows = await this.prisma.attachment.findMany({
      where: { ticketId, organizationId: ctx.organizationId },
      select: attachmentSelect,
      orderBy: { createdAt: 'asc' },
    });
    return rows as unknown as AttachmentDto[];
  }

  async upload(ctx: MembershipContext, ticketId: string, file: Express.Multer.File | undefined): Promise<AttachmentDto> {
    await this.assertTicketVisible(ctx, ticketId);
    const { fileName, contentType } = validateUpload(file);
    const storageKey = `orgs/${ctx.organizationId}/tickets/${ticketId}/${randomUUID()}`;

    await this.storage.put(storageKey, file!.buffer, contentType);
    try {
      const row = await this.prisma.attachment.create({
        data: {
          organizationId: ctx.organizationId,
          ticketId,
          uploaderMembershipId: ctx.id,
          fileName,
          contentType,
          size: file!.size,
          storageKey,
        },
        select: attachmentSelect,
      });
      return row as unknown as AttachmentDto;
    } catch (error) {
      await this.storage.delete(storageKey).catch(() => undefined);
      throw error;
    }
  }

  async download(
    ctx: MembershipContext,
    ticketId: string,
    attachmentId: string,
  ): Promise<{ stream: Readable; fileName: string; contentType: string; size: number }> {
    const attachment = await this.findVisible(ctx, ticketId, attachmentId);
    return {
      stream: await this.storage.get(attachment.storageKey),
      fileName: attachment.fileName,
      contentType: attachment.contentType,
      size: attachment.size,
    };
  }

  /** Uploader or an owner/admin may delete. */
  async remove(ctx: MembershipContext, ticketId: string, attachmentId: string): Promise<void> {
    const attachment = await this.findVisible(ctx, ticketId, attachmentId);
    if (attachment.uploaderMembershipId !== ctx.id && !MANAGER_ROLES.includes(ctx.role)) {
      throw new ForbiddenException('You cannot delete this attachment');
    }
    await this.prisma.attachment.delete({ where: { id: attachment.id } });
    // Metadata goes first: an orphaned object is unreachable, a dangling row is not.
    await this.storage.delete(attachment.storageKey).catch((error: Error) =>
      this.logger.warn(`Orphaned object ${attachment.storageKey}: ${error.message}`),
    );
  }

  private async findVisible(ctx: MembershipContext, ticketId: string, attachmentId: string) {
    await this.assertTicketVisible(ctx, ticketId);
    const attachment = await this.prisma.attachment.findFirst({
      where: { id: attachmentId, ticketId, organizationId: ctx.organizationId },
      select: { id: true, storageKey: true, fileName: true, contentType: true, size: true, uploaderMembershipId: true },
    });
    if (!attachment) throw new NotFoundException('Attachment not found');
    return attachment;
  }

  private async assertTicketVisible(ctx: MembershipContext, ticketId: string): Promise<void> {
    const ticket = await this.prisma.ticket.findFirst({
      where: { ...visibleTicketsWhere(ctx), id: ticketId },
      select: { id: true },
    });
    if (!ticket) throw new NotFoundException('Ticket not found');
  }
}

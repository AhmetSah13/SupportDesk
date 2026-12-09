import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { MessageDto, PaginatedResponse, TicketDto } from '@supportdesk/shared';
import { Prisma } from '../generated/prisma/client';
import { Role, TicketStatus } from '../generated/prisma/enums';
import { memberSelect } from '../common/selects';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import type { MembershipContext } from '../organizations/membership.guard';
import { AssignTicketDto, CreateTicketDto, ListTicketsQueryDto, UpdateTicketDto } from './dto/ticket.dto';
import { visibleTicketsWhere } from './ticket-visibility';

const ticketSelect = {
  id: true,
  number: true,
  title: true,
  description: true,
  status: true,
  priority: true,
  createdAt: true,
  updatedAt: true,
  slaBreachedAt: true,
  assigneeMembershipId: true,
  requester: { select: memberSelect },
  assignee: { select: memberSelect },
} satisfies Prisma.TicketSelect;

type TicketRow = Prisma.TicketGetPayload<{ select: typeof ticketSelect }>;

const MANAGER_ROLES: Role[] = [Role.OWNER, Role.ADMIN];
const CLOSED_STATUSES: TicketStatus[] = [TicketStatus.RESOLVED, TicketStatus.CLOSED];
const TICKET_NUMBER_PATTERN = /^#?(\d{1,9})$/;

/**
 * Every query is scoped by the caller's membership: organizationId always comes
 * from MembershipContext, and customers only see tickets they requested.
 */
@Injectable()
export class TicketsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
    private readonly notifications: NotificationsService,
  ) {}

  async list(ctx: MembershipContext, query: ListTicketsQueryDto): Promise<PaginatedResponse<TicketDto>> {
    const filters: Prisma.TicketWhereInput[] = [visibleTicketsWhere(ctx)];
    if (query.status) filters.push({ status: query.status });
    if (query.priority) filters.push({ priority: query.priority });
    // Customers only see their own tickets, so assignee filtering is a staff feature.
    if (query.assignee && ctx.role !== Role.CUSTOMER) {
      filters.push({
        assigneeMembershipId:
          query.assignee === 'unassigned' ? null : query.assignee === 'me' ? ctx.id : query.assignee,
      });
    }
    const search = query.q?.trim();
    if (search) {
      const numberMatch = TICKET_NUMBER_PATTERN.exec(search);
      filters.push({
        OR: [
          { title: { contains: search, mode: 'insensitive' } },
          { description: { contains: search, mode: 'insensitive' } },
          ...(numberMatch ? [{ number: Number(numberMatch[1]) }] : []),
        ],
      });
    }
    const where: Prisma.TicketWhereInput = { AND: filters };

    const sort = query.sort ?? 'createdAt';
    const order = query.order ?? 'desc';
    // Secondary key keeps page boundaries stable when the primary key has ties.
    const orderBy: Prisma.TicketOrderByWithRelationInput[] =
      sort === 'number' ? [{ number: order }] : [{ [sort]: order }, { number: 'desc' }];

    const [total, rows] = await this.prisma.$transaction([
      this.prisma.ticket.count({ where }),
      this.prisma.ticket.findMany({
        where,
        select: ticketSelect,
        orderBy,
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);
    return { items: rows.map(toTicketDto), total, page: query.page, pageSize: query.pageSize };
  }

  async create(ctx: MembershipContext, dto: CreateTicketDto): Promise<TicketDto> {
    const row = await this.prisma.$transaction(async (tx) => {
      // Row-level increment serializes concurrent creations per organization.
      const { ticketSeq } = await tx.organization.update({
        where: { id: ctx.organizationId },
        data: { ticketSeq: { increment: 1 } },
        select: { ticketSeq: true },
      });
      return tx.ticket.create({
        data: {
          organizationId: ctx.organizationId,
          number: ticketSeq,
          title: dto.title.trim(),
          description: dto.description,
          priority: dto.priority,
          requesterMembershipId: ctx.id,
        },
        select: ticketSelect,
      });
    });
    await this.realtime.notifyStaff({
      organizationId: ctx.organizationId,
      ticketId: row.id,
      ticketNumber: row.number,
      kind: 'ticket_created',
      title: row.title,
    });
    await this.notifications.enqueueTicketEmail({
      organizationId: ctx.organizationId,
      ticketId: row.id,
      kind: 'ticket_created',
      actorMembershipId: ctx.id,
    });
    return toTicketDto(row);
  }

  async findOne(ctx: MembershipContext, ticketId: string): Promise<TicketDto> {
    return toTicketDto(await this.findVisible(ctx, ticketId));
  }

  /** Owners/admins may update any ticket; agents only tickets assigned to them. */
  async update(ctx: MembershipContext, ticketId: string, dto: UpdateTicketDto): Promise<TicketDto> {
    const ticket = await this.findVisible(ctx, ticketId);
    const canUpdate =
      MANAGER_ROLES.includes(ctx.role) || (ctx.role === Role.AGENT && ticket.assigneeMembershipId === ctx.id);
    if (!canUpdate) throw new ForbiddenException('You cannot update this ticket');
    if (dto.status === undefined && dto.priority === undefined) {
      throw new BadRequestException('Provide status and/or priority');
    }

    const row = await this.prisma.ticket.update({
      where: { id_organizationId: { id: ticket.id, organizationId: ctx.organizationId } },
      data: { status: dto.status, priority: dto.priority, resolvedAt: resolvedAtFor(ticket, dto.status) },
      select: ticketSelect,
    });
    return toTicketDto(row);
  }

  /**
   * Assignee must be a staff membership of the caller's organization. The
   * composite (assigneeMembershipId, organizationId) FK enforces the same rule
   * in the database.
   */
  async assign(ctx: MembershipContext, ticketId: string, dto: AssignTicketDto): Promise<TicketDto> {
    const ticket = await this.findVisible(ctx, ticketId);

    if (dto.assigneeMembershipId !== null) {
      const assignee = await this.prisma.membership.findFirst({
        where: { id: dto.assigneeMembershipId, organizationId: ctx.organizationId },
        select: { role: true },
      });
      if (!assignee) throw new BadRequestException('Assignee is not a member of this organization');
      if (assignee.role === Role.CUSTOMER) throw new BadRequestException('Customers cannot be assigned tickets');
    }

    const row = await this.prisma.ticket.update({
      where: { id_organizationId: { id: ticket.id, organizationId: ctx.organizationId } },
      // Scalar update on purpose: a relation disconnect would also touch organizationId.
      data: { assigneeMembershipId: dto.assigneeMembershipId },
      select: ticketSelect,
    });
    return toTicketDto(row);
  }

  async listMessages(ctx: MembershipContext, ticketId: string): Promise<MessageDto[]> {
    const ticket = await this.findVisible(ctx, ticketId);
    return this.prisma.message.findMany({
      where: { ticketId: ticket.id, organizationId: ctx.organizationId },
      select: { id: true, body: true, createdAt: true, author: { select: memberSelect } },
      orderBy: { createdAt: 'asc' },
    }) as unknown as Promise<MessageDto[]>;
  }

  async addMessage(ctx: MembershipContext, ticketId: string, body: string): Promise<MessageDto> {
    const ticket = await this.findVisible(ctx, ticketId);
    const message = await this.prisma.message.create({
      data: { organizationId: ctx.organizationId, ticketId: ticket.id, authorMembershipId: ctx.id, body },
      select: { id: true, body: true, createdAt: true, author: { select: memberSelect } },
    }) as unknown as MessageDto;

    // Live delivery and notifications happen after the write; they never fail the request.
    await this.realtime.emitTicketMessage(
      { id: ticket.id, organizationId: ctx.organizationId, requesterMembershipId: ticket.requester.id },
      message,
    );
    const recipientUserIds = [ticket.requester, ticket.assignee]
      .filter((m): m is NonNullable<typeof m> => m !== null && m.id !== ctx.id)
      .map((m) => m.user.id);
    await this.realtime.notifyUsers(recipientUserIds, {
      organizationId: ctx.organizationId,
      ticketId: ticket.id,
      ticketNumber: ticket.number,
      kind: 'ticket_message',
      title: ticket.title,
    });
    await this.notifications.enqueueTicketEmail({
      organizationId: ctx.organizationId,
      ticketId: ticket.id,
      kind: 'ticket_message',
      actorMembershipId: ctx.id,
    });
    return message;
  }

  /** 404 for both missing and not-visible tickets to avoid disclosing existence. */
  private async findVisible(ctx: MembershipContext, ticketId: string): Promise<TicketRow> {
    const ticket = await this.prisma.ticket.findFirst({
      where: { ...visibleTicketsWhere(ctx), id: ticketId },
      select: ticketSelect,
    });
    if (!ticket) throw new NotFoundException('Ticket not found');
    return ticket;
  }
}

function toTicketDto(row: TicketRow): TicketDto {
  const { assigneeMembershipId: _assigneeId, ...rest } = row;
  // Dates are serialized to ISO strings by JSON; the cast reflects the wire format.
  return rest as unknown as TicketDto;
}

/**
 * Keeps resolvedAt in step with status transitions: stamped when a ticket first
 * moves into a closed status, cleared when it is reopened, untouched otherwise.
 */
function resolvedAtFor(ticket: TicketRow, nextStatus: TicketStatus | undefined): Date | null | undefined {
  if (nextStatus === undefined) return undefined;
  const wasClosed = CLOSED_STATUSES.includes(ticket.status);
  const isClosed = CLOSED_STATUSES.includes(nextStatus);
  if (isClosed && !wasClosed) return new Date();
  if (!isClosed && wasClosed) return null;
  return undefined;
}

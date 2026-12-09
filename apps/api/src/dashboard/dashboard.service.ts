import { Injectable } from '@nestjs/common';
import {
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  type AgentWorkloadDto,
  type DashboardSummaryDto,
  type TicketTrendPointDto,
} from '@supportdesk/shared';
import { Role, TicketStatus } from '../generated/prisma/enums';
import type { MembershipContext } from '../organizations/membership.guard';
import { PrismaService } from '../prisma/prisma.service';
import { visibleTicketsWhere } from '../tickets/ticket-visibility';

const ACTIVE_STATUSES: TicketStatus[] = [TicketStatus.OPEN, TicketStatus.IN_PROGRESS];
const DAY_MS = 24 * 60 * 60 * 1000;

const toUtcDay = (date: Date): string => date.toISOString().slice(0, 10);

/**
 * Read-only aggregates for the dashboard. Every query starts from
 * visibleTicketsWhere(ctx), the same tenant/role filter the REST API uses, so
 * customers only ever aggregate their own tickets.
 */
@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async summary(ctx: MembershipContext): Promise<DashboardSummaryDto> {
    const where = visibleTicketsWhere(ctx);
    const [byStatus, byPriority, unassigned] = await Promise.all([
      this.prisma.ticket.groupBy({ by: ['status'], where, _count: { _all: true } }),
      this.prisma.ticket.groupBy({ by: ['priority'], where, _count: { _all: true } }),
      this.prisma.ticket.count({
        where: { AND: [where, { assigneeMembershipId: null, status: { in: ACTIVE_STATUSES } }] },
      }),
    ]);
    const statusCount = new Map(byStatus.map((row) => [row.status, row._count._all]));
    const priorityCount = new Map(byPriority.map((row) => [row.priority, row._count._all]));

    return {
      total: byStatus.reduce((sum, row) => sum + row._count._all, 0),
      open: ACTIVE_STATUSES.reduce((sum, status) => sum + (statusCount.get(status) ?? 0), 0),
      unassigned,
      // Fixed key order with explicit zeros keeps charts stable.
      byStatus: TICKET_STATUSES.map((key) => ({ key, count: statusCount.get(key) ?? 0 })),
      byPriority: TICKET_PRIORITIES.map((key) => ({ key, count: priorityCount.get(key) ?? 0 })),
    };
  }

  /**
   * Created vs. resolved tickets per UTC day. Bucketing happens in Node instead
   * of raw SQL so the tenant filter stays the single Prisma visibility rule.
   */
  async trend(ctx: MembershipContext, days: number): Promise<TicketTrendPointDto[]> {
    const today = new Date(`${toUtcDay(new Date())}T00:00:00.000Z`);
    const since = new Date(today.getTime() - (days - 1) * DAY_MS);
    const where = visibleTicketsWhere(ctx);

    const [created, resolved] = await Promise.all([
      this.prisma.ticket.findMany({ where: { AND: [where, { createdAt: { gte: since } }] }, select: { createdAt: true } }),
      this.prisma.ticket.findMany({
        where: { AND: [where, { resolvedAt: { gte: since } }] },
        select: { resolvedAt: true },
      }),
    ]);

    const points = new Map<string, TicketTrendPointDto>();
    for (let i = 0; i < days; i++) {
      const date = toUtcDay(new Date(since.getTime() + i * DAY_MS));
      points.set(date, { date, created: 0, resolved: 0 });
    }
    for (const { createdAt } of created) {
      const point = points.get(toUtcDay(createdAt));
      if (point) point.created++;
    }
    for (const { resolvedAt } of resolved) {
      const point = resolvedAt && points.get(toUtcDay(resolvedAt));
      if (point) point.resolved++;
    }
    return [...points.values()];
  }

  /** Active tickets per staff member of the caller's organization (staff only). */
  async agentWorkload(ctx: MembershipContext): Promise<AgentWorkloadDto[]> {
    const [staff, counts] = await Promise.all([
      this.prisma.membership.findMany({
        where: { organizationId: ctx.organizationId, role: { not: Role.CUSTOMER } },
        select: { id: true, user: { select: { name: true } } },
        orderBy: { user: { name: 'asc' } },
      }),
      this.prisma.ticket.groupBy({
        by: ['assigneeMembershipId', 'status'],
        where: {
          organizationId: ctx.organizationId,
          assigneeMembershipId: { not: null },
          status: { in: ACTIVE_STATUSES },
        },
        _count: { _all: true },
      }),
    ]);

    const countFor = (membershipId: string, status: TicketStatus) =>
      counts.find((row) => row.assigneeMembershipId === membershipId && row.status === status)?._count._all ?? 0;

    return staff.map((member) => ({
      membershipId: member.id,
      name: member.user.name,
      open: countFor(member.id, TicketStatus.OPEN),
      inProgress: countFor(member.id, TicketStatus.IN_PROGRESS),
    }));
  }
}

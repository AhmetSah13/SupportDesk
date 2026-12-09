import { BadRequestException, UseGuards } from '@nestjs/common';
import { Args, ID, Int, Query, Resolver } from '@nestjs/graphql';
import { Role } from '../generated/prisma/enums';
import { CurrentMembership, type MembershipContext, OrgMembershipGuard, OrgRoles } from '../organizations/membership.guard';
import { AgentWorkload, DashboardSummary, TicketTrendPoint } from './dashboard.models';
import { DashboardService } from './dashboard.service';

const MIN_TREND_DAYS = 7;
const MAX_TREND_DAYS = 90;
const DEFAULT_TREND_DAYS = 14;

/**
 * Tenant-scoped dashboard queries. Every field takes orgId and runs behind
 * OrgMembershipGuard, exactly like the REST routes under /organizations/:orgId.
 */
@Resolver()
@UseGuards(OrgMembershipGuard)
export class DashboardResolver {
  constructor(private readonly dashboard: DashboardService) {}

  @Query(() => DashboardSummary)
  dashboardSummary(
    @Args('orgId', { type: () => ID }) _orgId: string,
    @CurrentMembership() ctx: MembershipContext,
  ): Promise<DashboardSummary> {
    return this.dashboard.summary(ctx);
  }

  @Query(() => [TicketTrendPoint])
  ticketTrend(
    @Args('orgId', { type: () => ID }) _orgId: string,
    @Args('days', { type: () => Int, defaultValue: DEFAULT_TREND_DAYS }) days: number,
    @CurrentMembership() ctx: MembershipContext,
  ): Promise<TicketTrendPoint[]> {
    if (days < MIN_TREND_DAYS || days > MAX_TREND_DAYS) {
      throw new BadRequestException(`days must be between ${MIN_TREND_DAYS} and ${MAX_TREND_DAYS}`);
    }
    return this.dashboard.trend(ctx, days);
  }

  @Query(() => [AgentWorkload])
  @OrgRoles(Role.OWNER, Role.ADMIN, Role.AGENT)
  agentWorkload(
    @Args('orgId', { type: () => ID }) _orgId: string,
    @CurrentMembership() ctx: MembershipContext,
  ): Promise<AgentWorkload[]> {
    return this.dashboard.agentWorkload(ctx);
  }
}

import type { AgentWorkloadDto, DashboardSummaryDto, TicketTrendPointDto } from '@supportdesk/shared';

export const TREND_DAYS_OPTIONS = [7, 14, 30] as const;
export const DEFAULT_TREND_DAYS = 14;

/** One round trip for the dashboard; workload is requested for staff only. */
export const DASHBOARD_QUERY = /* GraphQL */ `
  query Dashboard($orgId: ID!, $days: Int!, $staff: Boolean!) {
    dashboardSummary(orgId: $orgId) {
      total
      open
      unassigned
      byStatus { key count }
      byPriority { key count }
    }
    ticketTrend(orgId: $orgId, days: $days) { date created resolved }
    agentWorkload(orgId: $orgId) @include(if: $staff) { membershipId name open inProgress }
  }
`;

export interface DashboardData {
  dashboardSummary: DashboardSummaryDto;
  ticketTrend: TicketTrendPointDto[];
  agentWorkload?: AgentWorkloadDto[];
}

/** Normalizes the ?days= URL parameter to one of the offered ranges. */
export function parseTrendDays(raw: string | string[] | undefined | null): number {
  const value = Number(Array.isArray(raw) ? raw[0] : raw);
  return (TREND_DAYS_OPTIONS as readonly number[]).includes(value) ? value : DEFAULT_TREND_DAYS;
}

import { HydrationBoundary } from '@tanstack/react-query';
import type { Metadata } from 'next';
import { isStaff } from '@supportdesk/shared';
import { DashboardView } from '@/components/dashboard-view';
import { DASHBOARD_QUERY, parseTrendDays, type DashboardData } from '@/lib/dashboard-query';
import { queryKeys } from '@/lib/query-keys';
import { getServerMemberships, serverGql } from '@/lib/server-api';
import { dehydrateEntries } from '@/lib/server-prefetch';

export const metadata: Metadata = { title: 'Dashboard' };

/**
 * Server Component: runs the tenant-scoped GraphQL dashboard query during SSR
 * so charts render with data on first paint. The API applies the same
 * membership guard as for browser requests.
 */
export default async function DashboardPage({
  params,
  searchParams,
}: {
  params: Promise<{ orgId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ orgId }, query] = await Promise.all([params, searchParams]);
  const days = parseTrendDays(query.days);
  const membership = (await getServerMemberships())?.find((m) => m.organization.id === orgId);

  let state = dehydrateEntries([]);
  if (membership) {
    const staff = isStaff(membership.role);
    const data = await serverGql<DashboardData>(DASHBOARD_QUERY, { orgId, days, staff });
    state = dehydrateEntries([[queryKeys.dashboard(orgId, days, staff), data]]);
  }

  return (
    <HydrationBoundary state={state}>
      <DashboardView days={days} />
    </HydrationBoundary>
  );
}

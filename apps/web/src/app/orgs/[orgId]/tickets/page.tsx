import { HydrationBoundary } from '@tanstack/react-query';
import type { Metadata } from 'next';
import type { PaginatedResponse, TicketDto } from '@supportdesk/shared';
import { TicketList } from '@/components/ticket-list';
import { queryKeys } from '@/lib/query-keys';
import { getServerApi } from '@/lib/server-api';
import { dehydrateEntries } from '@/lib/server-prefetch';
import { parseTicketParams, toSearchParams } from '@/lib/ticket-params';

export const metadata: Metadata = { title: 'Tickets' };

/**
 * Server Component: list state comes from the URL, so the first page of
 * results (search, filters, sort, pagination applied by the API) is rendered
 * on the server and hydrated under the same query key the client uses.
 */
export default async function TicketsPage({
  params,
  searchParams,
}: {
  params: Promise<{ orgId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ orgId }, raw] = await Promise.all([params, searchParams]);
  const listParams = parseTicketParams(raw);
  const query = toSearchParams(listParams).toString();
  const data = await getServerApi<PaginatedResponse<TicketDto>>(
    `/organizations/${orgId}/tickets${query ? `?${query}` : ''}`,
  );

  return (
    <HydrationBoundary state={dehydrateEntries([[queryKeys.tickets(orgId, listParams), data]])}>
      <TicketList />
    </HydrationBoundary>
  );
}

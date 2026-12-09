import { HydrationBoundary } from '@tanstack/react-query';
import type { Metadata } from 'next';
import type { MessageDto, TicketDto } from '@supportdesk/shared';
import { TicketDetail } from '@/components/ticket-detail';
import { queryKeys } from '@/lib/query-keys';
import { getServerApi } from '@/lib/server-api';
import { dehydrateEntries } from '@/lib/server-prefetch';

export const metadata: Metadata = { title: 'Ticket' };

/** Server Component: ticket and conversation are fetched in parallel during SSR. */
export default async function TicketPage({ params }: { params: Promise<{ orgId: string; ticketId: string }> }) {
  const { orgId, ticketId } = await params;
  const base = `/organizations/${orgId}/tickets/${encodeURIComponent(ticketId)}`;
  const [ticket, messages] = await Promise.all([
    getServerApi<TicketDto>(base),
    getServerApi<MessageDto[]>(`${base}/messages`),
  ]);

  return (
    <HydrationBoundary
      state={dehydrateEntries([
        [queryKeys.ticket(orgId, ticketId), ticket],
        [queryKeys.messages(orgId, ticketId), messages],
      ])}
    >
      <TicketDetail ticketId={ticketId} />
    </HydrationBoundary>
  );
}

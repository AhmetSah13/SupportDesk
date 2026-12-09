import { HydrationBoundary } from '@tanstack/react-query';
import type { Metadata } from 'next';
import { isStaff, type MemberDto } from '@supportdesk/shared';
import { MembersView } from '@/components/members-view';
import { queryKeys } from '@/lib/query-keys';
import { getServerApi, getServerMemberships } from '@/lib/server-api';
import { dehydrateEntries } from '@/lib/server-prefetch';

export const metadata: Metadata = { title: 'Members' };

export default async function MembersPage({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  const membership = (await getServerMemberships())?.find((m) => m.organization.id === orgId);
  // Customers may not list members (the API returns 403), so only staff prefetch.
  const members =
    membership && isStaff(membership.role) ? await getServerApi<MemberDto[]>(`/organizations/${orgId}/members`) : null;

  return (
    <HydrationBoundary state={dehydrateEntries([[queryKeys.members(orgId), members]])}>
      <MembersView />
    </HydrationBoundary>
  );
}

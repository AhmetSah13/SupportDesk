import { HydrationBoundary } from '@tanstack/react-query';
import type { Metadata } from 'next';
import { AppShell } from '@/components/app-shell';
import { OrganizationPicker } from '@/components/organization-picker';
import { queryKeys } from '@/lib/query-keys';
import { getServerMemberships } from '@/lib/server-api';
import { dehydrateEntries } from '@/lib/server-prefetch';

export const metadata: Metadata = { title: 'Organizations' };

export default async function OrgsPage() {
  const state = dehydrateEntries([[queryKeys.memberships, await getServerMemberships()]]);
  return (
    <HydrationBoundary state={state}>
      <AppShell>
        <OrganizationPicker />
      </AppShell>
    </HydrationBoundary>
  );
}

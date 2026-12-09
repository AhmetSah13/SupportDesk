import { HydrationBoundary } from '@tanstack/react-query';
import { notFound } from 'next/navigation';
import { AppShell } from '@/components/app-shell';
import { queryKeys } from '@/lib/query-keys';
import { getServerMemberships } from '@/lib/server-api';
import { dehydrateEntries } from '@/lib/server-prefetch';

/**
 * Server Component: resolves the caller's memberships during SSR. A known
 * non-member gets a real 404 before any client code runs; when the server has
 * no valid access cookie, the client shell resolves membership itself.
 */
export default async function OrgLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ orgId: string }>;
}) {
  const { orgId } = await params;
  const memberships = await getServerMemberships();
  if (memberships && !memberships.some((m) => m.organization.id === orgId)) notFound();

  return (
    <HydrationBoundary state={dehydrateEntries([[queryKeys.memberships, memberships]])}>
      <AppShell orgId={orgId}>{children}</AppShell>
    </HydrationBoundary>
  );
}

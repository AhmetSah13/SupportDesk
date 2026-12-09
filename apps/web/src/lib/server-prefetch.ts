import { dehydrate, QueryClient, type DehydratedState, type QueryKey } from '@tanstack/react-query';

/**
 * Seeds a request-scoped QueryClient with data fetched in a Server Component
 * and returns it dehydrated for <HydrationBoundary>. Entries whose fetch
 * returned null (no/expired access cookie, 403, 404) are skipped, so the
 * client simply fetches them itself.
 */
export function dehydrateEntries(entries: [QueryKey, unknown][]): DehydratedState {
  const client = new QueryClient();
  for (const [key, data] of entries) {
    if (data !== null && data !== undefined) client.setQueryData(key, data);
  }
  return dehydrate(client);
}

import { cookies } from 'next/headers';
import { cache } from 'react';
import type { MembershipDto, UserDto } from '@supportdesk/shared';

/**
 * Server-side API access for Server Components. It forwards the httpOnly
 * `sd_access` cookie (a copy of the 15-minute access token) as a Bearer header
 * straight to the API. The refresh token is never touched on the server, so
 * rotation and reuse detection stay entirely in the browser flow. When the
 * cookie is missing or expired every helper returns null and the page falls
 * back to client-side fetching after the browser refreshes its session.
 */
const API_ORIGIN = process.env.API_ORIGIN ?? 'http://localhost:4100';
const ACCESS_COOKIE = 'sd_access';

async function serverFetch<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T | null> {
  const token = (await cookies()).get(ACCESS_COOKIE)?.value;
  if (!token) return null;
  try {
    const res = await fetch(`${API_ORIGIN}/api${path}`, {
      method: init?.method ?? 'GET',
      headers: {
        authorization: `Bearer ${token}`,
        ...(init?.body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
      cache: 'no-store',
    });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    // API unreachable: render without prefetched data instead of failing the page.
    return null;
  }
}

export const getServerApi = serverFetch;

/** Deduplicated per request via React cache(): layouts and pages share one call. */
export const getServerUser = cache(() => serverFetch<UserDto>('/auth/me'));
export const getServerMemberships = cache(() => serverFetch<MembershipDto[]>('/organizations'));

/** Read-only GraphQL from Server Components; null on any error. */
export async function serverGql<T>(query: string, variables: Record<string, unknown>): Promise<T | null> {
  const payload = await serverFetch<{ data: T | null; errors?: unknown[] }>('/graphql', {
    method: 'POST',
    body: { query, variables },
  });
  return payload && !payload.errors?.length ? payload.data : null;
}

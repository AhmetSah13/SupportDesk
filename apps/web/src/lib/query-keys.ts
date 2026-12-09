import type { TicketListParams } from './ticket-params';

/**
 * Query key factory. Every tenant-scoped key starts with ['org', orgId], so a
 * cache entry can only ever be read by a component rendering that organization,
 * and switching organizations can drop other tenants' entries by prefix.
 */
export const queryKeys = {
  memberships: ['memberships'] as const,
  org: (orgId: string) => ['org', orgId] as const,
  tickets: (orgId: string, params: TicketListParams) => ['org', orgId, 'tickets', params] as const,
  ticket: (orgId: string, ticketId: string) => ['org', orgId, 'ticket', ticketId] as const,
  messages: (orgId: string, ticketId: string) => ['org', orgId, 'ticket', ticketId, 'messages'] as const,
  members: (orgId: string) => ['org', orgId, 'members'] as const,
  dashboard: (orgId: string, days: number, staff: boolean) => ['org', orgId, 'dashboard', { days, staff }] as const,
  attachments: (orgId: string, ticketId: string) => ['org', orgId, 'ticket', ticketId, 'attachments'] as const,
  kb: (orgId: string) => ['org', orgId, 'kb'] as const,
  kbList: (orgId: string, params: { q: string; status: string }) => ['org', orgId, 'kb', 'list', params] as const,
  kbArticle: (orgId: string, articleId: string) => ['org', orgId, 'kb', 'article', articleId] as const,
};

/** True when a cache key belongs to an organization other than `orgId`. */
export const isOtherOrgKey = (key: readonly unknown[], orgId: string): boolean =>
  key[0] === 'org' && key[1] !== orgId;

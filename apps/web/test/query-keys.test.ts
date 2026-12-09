import { describe, expect, it } from 'vitest';
import { isOtherOrgKey, queryKeys } from '@/lib/query-keys';
import { DEFAULT_TICKET_PARAMS } from '@/lib/ticket-params';

describe('tenant-scoped query keys', () => {
  it('prefixes every tenant key with its organization so other tenants can be evicted on switch', () => {
    const keys = [
      queryKeys.tickets('org-a', DEFAULT_TICKET_PARAMS),
      queryKeys.ticket('org-a', 't1'),
      queryKeys.messages('org-a', 't1'),
      queryKeys.attachments('org-a', 't1'),
      queryKeys.members('org-a'),
      queryKeys.dashboard('org-a', 30, true),
      queryKeys.kbArticle('org-a', 'k1'),
    ];
    for (const key of keys) {
      expect(key.slice(0, 2)).toEqual(['org', 'org-a']);
      expect(isOtherOrgKey(key, 'org-a')).toBe(false);
      expect(isOtherOrgKey(key, 'org-b')).toBe(true);
    }
    // User-level keys are never treated as tenant data.
    expect(isOtherOrgKey(queryKeys.memberships, 'org-b')).toBe(false);
  });
});

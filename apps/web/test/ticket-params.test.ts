import { describe, expect, it } from 'vitest';
import { DEFAULT_TICKET_PARAMS, parseTicketParams, toSearchParams } from '@/lib/ticket-params';

describe('ticket list URL params', () => {
  it('normalizes untrusted URL params to allowed values and limits', () => {
    const params = parseTicketParams(
      new URLSearchParams({
        q: `  ${'x'.repeat(250)}  `,
        status: 'DROP TABLE',
        priority: 'URGENT',
        assignee: "me' OR 1=1",
        sort: 'password',
        order: 'asc',
        page: '-3',
        pageSize: '100000',
      }),
    );
    expect(params).toEqual({
      ...DEFAULT_TICKET_PARAMS,
      q: 'x'.repeat(200),
      priority: 'URGENT',
      order: 'asc',
      pageSize: 100,
    });
    expect(parseTicketParams({ assignee: ['unassigned', 'me'], page: '2' })).toMatchObject({ assignee: 'unassigned', page: 2 });
  });

  it('serializes without defaults and round-trips through the parser', () => {
    expect(toSearchParams(DEFAULT_TICKET_PARAMS).toString()).toBe('');
    const params = { ...DEFAULT_TICKET_PARAMS, q: 'login', status: 'OPEN' as const, page: 3 };
    const search = toSearchParams(params);
    expect(search.toString()).toBe('q=login&status=OPEN&page=3');
    expect(parseTicketParams(search)).toEqual(params);
  });
});

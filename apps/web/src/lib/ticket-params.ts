import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  SORT_ORDERS,
  TICKET_PRIORITIES,
  TICKET_SORT_FIELDS,
  TICKET_STATUSES,
  type SortOrder,
  type TicketPriority,
  type TicketSortField,
  type TicketStatus,
} from '@supportdesk/shared';

/** Ticket list state lives in the URL so it is shareable and server-renderable. */
export interface TicketListParams {
  q: string;
  status: TicketStatus | '';
  priority: TicketPriority | '';
  assignee: string;
  sort: TicketSortField;
  order: SortOrder;
  page: number;
  pageSize: number;
}

export const DEFAULT_TICKET_PARAMS: TicketListParams = {
  q: '',
  status: '',
  priority: '',
  assignee: '',
  sort: 'createdAt',
  order: 'desc',
  page: 1,
  pageSize: DEFAULT_PAGE_SIZE,
};

type RawParams = Record<string, string | string[] | undefined>;

const oneOf = <T extends string>(allowed: readonly T[], value: string | undefined, fallback: T | ''): T | '' =>
  value && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;

const positiveInt = (value: string | undefined, fallback: number, max = Number.MAX_SAFE_INTEGER): number => {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 1 ? Math.min(parsed, max) : fallback;
};

/**
 * Normalizes untrusted URL params. Server and client both use this, so they
 * build identical query keys and the server-prefetched page hydrates cleanly.
 */
export function parseTicketParams(raw: RawParams | URLSearchParams): TicketListParams {
  const get = (key: string): string | undefined => {
    if (raw instanceof URLSearchParams) return raw.get(key) ?? undefined;
    const value = raw[key];
    return Array.isArray(value) ? value[0] : value;
  };
  return {
    q: (get('q') ?? '').trim().slice(0, 200),
    status: oneOf(TICKET_STATUSES, get('status'), ''),
    priority: oneOf(TICKET_PRIORITIES, get('priority'), ''),
    assignee: /^(me|unassigned|[0-9a-f-]{36})$/i.test(get('assignee') ?? '') ? get('assignee')! : '',
    sort: oneOf(TICKET_SORT_FIELDS, get('sort'), DEFAULT_TICKET_PARAMS.sort) as TicketSortField,
    order: oneOf(SORT_ORDERS, get('order'), DEFAULT_TICKET_PARAMS.order) as SortOrder,
    page: positiveInt(get('page'), 1),
    pageSize: positiveInt(get('pageSize'), DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE),
  };
}

/** Serializes params, omitting defaults to keep URLs short. */
export function toSearchParams(params: TicketListParams): URLSearchParams {
  const search = new URLSearchParams();
  for (const key of Object.keys(params) as (keyof TicketListParams)[]) {
    const value = params[key];
    if (value !== '' && value !== DEFAULT_TICKET_PARAMS[key]) search.set(key, String(value));
  }
  return search;
}

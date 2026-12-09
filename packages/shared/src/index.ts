// Shared domain constants and API contract types used by the API and web app.

export const ROLES = ['OWNER', 'ADMIN', 'AGENT', 'CUSTOMER'] as const;
export type Role = (typeof ROLES)[number];

export const TICKET_STATUSES = ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export const TICKET_PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] as const;
export type TicketPriority = (typeof TICKET_PRIORITIES)[number];

/** Roles that work tickets on behalf of the organization. */
export const STAFF_ROLES: readonly Role[] = ['OWNER', 'ADMIN', 'AGENT'];
/** Roles that manage members and assign tickets. */
export const MANAGER_ROLES: readonly Role[] = ['OWNER', 'ADMIN'];

export const isStaff = (role: Role): boolean => STAFF_ROLES.includes(role);
export const isManager = (role: Role): boolean => MANAGER_ROLES.includes(role);

export interface UserDto {
  id: string;
  email: string;
  name: string;
}

export interface AuthResponse {
  accessToken: string;
  user: UserDto;
}

export interface MembershipDto {
  id: string;
  role: Role;
  organization: { id: string; name: string; slug: string };
}

export interface MemberDto {
  id: string;
  role: Role;
  user: UserDto;
}

export interface TicketDto {
  id: string;
  number: number;
  title: string;
  description: string;
  status: TicketStatus;
  priority: TicketPriority;
  createdAt: string;
  updatedAt: string;
  requester: MemberDto;
  assignee: MemberDto | null;
  /** Set by the periodic SLA check once an open ticket passed its deadline. */
  slaBreachedAt: string | null;
}

export interface MessageDto {
  id: string;
  body: string;
  createdAt: string;
  author: MemberDto;
}

// ---- Phase 2: ticket list query and pagination ----

export const TICKET_SORT_FIELDS = ['createdAt', 'updatedAt', 'priority', 'status', 'number'] as const;
export type TicketSortField = (typeof TICKET_SORT_FIELDS)[number];

export const SORT_ORDERS = ['asc', 'desc'] as const;
export type SortOrder = (typeof SORT_ORDERS)[number];

/** Special assignee filter values; any other value is a membership id. */
export const ASSIGNEE_FILTERS = ['me', 'unassigned'] as const;

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

// ---- Phase 2: dashboard (GraphQL) result shapes ----

export interface CountBucket<K extends string = string> {
  key: K;
  count: number;
}

export interface DashboardSummaryDto {
  total: number;
  open: number;
  unassigned: number;
  byStatus: CountBucket<TicketStatus>[];
  byPriority: CountBucket<TicketPriority>[];
}

export interface TicketTrendPointDto {
  date: string; // YYYY-MM-DD (UTC)
  created: number;
  resolved: number;
}

export interface AgentWorkloadDto {
  membershipId: string;
  name: string;
  open: number;
  inProgress: number;
}

// ---- Phase 3: knowledge base, attachments, realtime ----

export const ARTICLE_STATUSES = ['DRAFT', 'PUBLISHED'] as const;
export type ArticleStatus = (typeof ARTICLE_STATUSES)[number];

export interface ArticleSummaryDto {
  id: string;
  title: string;
  excerpt: string;
  tags: string[];
  status: ArticleStatus;
  authorName: string;
  updatedAt: string;
}

export interface ArticleDto extends Omit<ArticleSummaryDto, 'excerpt'> {
  body: string;
  createdAt: string;
}

/** Attachment limits shared by the API (authoritative) and the upload UI. */
export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
/** Allowed extensions and the only content type accepted for each. */
export const ATTACHMENT_TYPES: Readonly<Record<string, string>> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  pdf: 'application/pdf',
  txt: 'text/plain',
  csv: 'text/csv',
  log: 'text/plain',
};

export interface AttachmentDto {
  id: string;
  fileName: string;
  contentType: string;
  size: number;
  createdAt: string;
  uploader: MemberDto;
}

/** Socket.IO namespace and event names. */
export const REALTIME_NAMESPACE = '/realtime';
export const REALTIME_EVENTS = {
  subscribeTicket: 'ticket:subscribe',
  unsubscribeTicket: 'ticket:unsubscribe',
  subscribeOrg: 'org:subscribe',
  ticketMessage: 'ticket:message',
  notification: 'notification',
  /** Server → client: the access token expired; refresh and reconnect. */
  sessionExpired: 'session:expired',
  /** Server → client: membership changed; re-subscribe (permissions are re-checked). */
  accessChanged: 'access:changed',
} as const;

export interface TicketMessageEvent {
  organizationId: string;
  ticketId: string;
  message: MessageDto;
}

export type NotificationKind = 'ticket_created' | 'ticket_message' | 'sla_breached';

export interface NotificationEvent {
  organizationId: string;
  ticketId: string;
  ticketNumber: number;
  kind: NotificationKind;
  title: string;
}

/** Ack payload for socket subscriptions. */
export interface SubscribeAck {
  ok: boolean;
  error?: string;
}

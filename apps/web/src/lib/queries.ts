'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  ArticleDto,
  ArticleStatus,
  ArticleSummaryDto,
  AttachmentDto,
  MemberDto,
  MembershipDto,
  MessageDto,
  PaginatedResponse,
  Role,
  TicketDto,
  TicketPriority,
  TicketStatus,
} from '@supportdesk/shared';
import { api, apiBlob, gql } from './api';
import { DASHBOARD_QUERY, type DashboardData } from './dashboard-query';
import { queryKeys } from './query-keys';
import { type TicketListParams, toSearchParams } from './ticket-params';
import type { ArticleValues, MemberValues, OrganizationValues, TicketValues } from './schemas';

const orgPath = (orgId: string) => `/organizations/${orgId}`;

// ---- Queries ----

export const useMemberships = () =>
  useQuery({ queryKey: queryKeys.memberships, queryFn: () => api<MembershipDto[]>('GET', '/organizations') });

export function useTickets(orgId: string, params: TicketListParams) {
  const query = toSearchParams(params).toString();
  return useQuery({
    queryKey: queryKeys.tickets(orgId, params),
    queryFn: () => api<PaginatedResponse<TicketDto>>('GET', `${orgPath(orgId)}/tickets${query ? `?${query}` : ''}`),
    // Keep the previous page visible while the next one loads, but never across
    // organizations: placeholder data from another tenant must not be shown.
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === orgId ? previous : undefined,
  });
}

export const useTicket = (orgId: string, ticketId: string) =>
  useQuery({
    queryKey: queryKeys.ticket(orgId, ticketId),
    queryFn: () => api<TicketDto>('GET', `${orgPath(orgId)}/tickets/${ticketId}`),
  });

export const useMessages = (orgId: string, ticketId: string) =>
  useQuery({
    queryKey: queryKeys.messages(orgId, ticketId),
    queryFn: () => api<MessageDto[]>('GET', `${orgPath(orgId)}/tickets/${ticketId}/messages`),
  });

export const useMembers = (orgId: string, enabled = true) =>
  useQuery({
    queryKey: queryKeys.members(orgId),
    queryFn: () => api<MemberDto[]>('GET', `${orgPath(orgId)}/members`),
    enabled,
  });

export const useDashboard = (orgId: string, days: number, staff: boolean) =>
  useQuery({
    queryKey: queryKeys.dashboard(orgId, days, staff),
    queryFn: () => gql<DashboardData>(DASHBOARD_QUERY, { orgId, days, staff }),
  });

export const useAttachments = (orgId: string, ticketId: string) =>
  useQuery({
    queryKey: queryKeys.attachments(orgId, ticketId),
    queryFn: () => api<AttachmentDto[]>('GET', `${orgPath(orgId)}/tickets/${ticketId}/attachments`),
  });

export function useArticles(orgId: string, q: string, status: ArticleStatus | 'ALL') {
  const params = new URLSearchParams();
  if (q) params.set('q', q);
  if (status !== 'ALL') params.set('status', status);
  const query = params.toString();
  return useQuery({
    queryKey: queryKeys.kbList(orgId, { q, status }),
    queryFn: () => api<ArticleSummaryDto[]>('GET', `${orgPath(orgId)}/kb/articles${query ? `?${query}` : ''}`),
    placeholderData: (previous, previousQuery) => (previousQuery?.queryKey[1] === orgId ? previous : undefined),
  });
}

export const useArticle = (orgId: string, articleId: string) =>
  useQuery({
    queryKey: queryKeys.kbArticle(orgId, articleId),
    queryFn: () => api<ArticleDto>('GET', `${orgPath(orgId)}/kb/articles/${articleId}`),
  });

// ---- Mutations (each invalidates only the affected organization's cache) ----

export function useCreateOrganization() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (values: OrganizationValues) => api<MembershipDto>('POST', '/organizations', values),
    onSuccess: () => client.invalidateQueries({ queryKey: queryKeys.memberships }),
  });
}

export function useCreateTicket(orgId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (values: TicketValues) => api<TicketDto>('POST', `${orgPath(orgId)}/tickets`, values),
    onSuccess: () => client.invalidateQueries({ queryKey: queryKeys.org(orgId) }),
  });
}

/** Status/priority/assignee changes; updates the detail cache, then refreshes lists and charts. */
export function useUpdateTicket(orgId: string, ticketId: string) {
  const client = useQueryClient();
  const base = `${orgPath(orgId)}/tickets/${ticketId}`;
  return useMutation({
    mutationFn: (
      change: { status: TicketStatus } | { priority: TicketPriority } | { assigneeMembershipId: string | null },
    ) =>
      'assigneeMembershipId' in change
        ? api<TicketDto>('PATCH', `${base}/assignee`, change)
        : api<TicketDto>('PATCH', base, change),
    onSuccess: (ticket) => {
      client.setQueryData(queryKeys.ticket(orgId, ticketId), ticket);
      return client.invalidateQueries({
        queryKey: queryKeys.org(orgId),
        predicate: (q) => q.queryKey[2] !== 'ticket',
      });
    },
  });
}

export function useSendMessage(orgId: string, ticketId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: string) => api<MessageDto>('POST', `${orgPath(orgId)}/tickets/${ticketId}/messages`, { body }),
    onSuccess: (message) =>
      // The same message may already have arrived over the socket.
      client.setQueryData<MessageDto[]>(queryKeys.messages(orgId, ticketId), (old) =>
        old?.some((m) => m.id === message.id) ? old : [...(old ?? []), message],
      ),
  });
}

export function useAddMember(orgId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (values: MemberValues) => api<MemberDto>('POST', `${orgPath(orgId)}/members`, values),
    onSuccess: () => client.invalidateQueries({ queryKey: queryKeys.members(orgId) }),
  });
}

export function useUpdateMemberRole(orgId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ membershipId, role }: { membershipId: string; role: Role }) =>
      api<MemberDto>('PATCH', `${orgPath(orgId)}/members/${membershipId}`, { role }),
    // A role change can affect the caller's own permissions and the workload chart.
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: queryKeys.org(orgId) }),
        client.invalidateQueries({ queryKey: queryKeys.memberships }),
      ]),
  });
}

export function useRemoveMember(orgId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (membershipId: string) => api<void>('DELETE', `${orgPath(orgId)}/members/${membershipId}`),
    onSuccess: () => client.invalidateQueries({ queryKey: queryKeys.org(orgId) }),
  });
}

/** Tags are edited as a comma-separated string in the form. */
const toArticleBody = (values: ArticleValues) => ({
  ...values,
  tags: values.tags
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean),
});

export function useSaveArticle(orgId: string, articleId?: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (values: ArticleValues) =>
      articleId
        ? api<ArticleDto>('PATCH', `${orgPath(orgId)}/kb/articles/${articleId}`, toArticleBody(values))
        : api<ArticleDto>('POST', `${orgPath(orgId)}/kb/articles`, toArticleBody(values)),
    onSuccess: (article) => {
      client.setQueryData(queryKeys.kbArticle(orgId, article.id), article);
      return client.invalidateQueries({ queryKey: queryKeys.kb(orgId), predicate: (q) => q.queryKey[3] === 'list' });
    },
  });
}

export function useDeleteArticle(orgId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (articleId: string) => api<void>('DELETE', `${orgPath(orgId)}/kb/articles/${articleId}`),
    onSuccess: (_data, articleId) => {
      client.removeQueries({ queryKey: queryKeys.kbArticle(orgId, articleId) });
      return client.invalidateQueries({ queryKey: queryKeys.kb(orgId) });
    },
  });
}

export function useUploadAttachment(orgId: string, ticketId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (file: File) => {
      const form = new FormData();
      form.append('file', file);
      return api<AttachmentDto>('POST', `${orgPath(orgId)}/tickets/${ticketId}/attachments`, form);
    },
    onSuccess: () => client.invalidateQueries({ queryKey: queryKeys.attachments(orgId, ticketId) }),
  });
}

export function useDeleteAttachment(orgId: string, ticketId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (attachmentId: string) =>
      api<void>('DELETE', `${orgPath(orgId)}/tickets/${ticketId}/attachments/${attachmentId}`),
    onSuccess: () => client.invalidateQueries({ queryKey: queryKeys.attachments(orgId, ticketId) }),
  });
}

/** Downloads through the API (authorized per request) and saves via a temporary object URL. */
export async function downloadAttachment(orgId: string, ticketId: string, attachment: AttachmentDto): Promise<void> {
  const blob = await apiBlob(`${orgPath(orgId)}/tickets/${ticketId}/attachments/${attachment.id}/download`);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = attachment.fileName;
  link.click();
  // Revoke after the click has been handled; revoking synchronously can cancel the download.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { AlarmClock, ArrowLeft, Loader2, MessagesSquare, SearchX, Send } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import {
  isManager,
  isStaff,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  type MessageDto,
  type TicketDto,
  type TicketPriority,
  type TicketStatus,
} from '@supportdesk/shared';
import { EmptyState, ErrorState } from '@/components/states';
import { TicketAttachments } from '@/components/ticket-attachments';
import { PriorityLabel, RoleBadge, StatusBadge } from '@/components/ticket-badges';
import { Badge } from '@/components/ui/badge';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldError } from '@/components/ui/field';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { ApiError } from '@/lib/api';
import { formatDateTime, formatRelative, initials, PRIORITY_LABELS, STATUS_LABELS } from '@/lib/format';
import { useMembership } from '@/lib/org-context';
import { useMembers, useMessages, useSendMessage, useTicket, useUpdateTicket } from '@/lib/queries';
import { useTicketRealtime } from '@/lib/realtime';
import { messageSchema, type MessageValues } from '@/lib/schemas';
import { cn } from '@/lib/utils';

const UNASSIGNED = 'unassigned';

function Property({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      {children}
    </div>
  );
}

function MessageItem({ message, ownMembershipId }: { message: MessageDto; ownMembershipId: string }) {
  const own = message.author.id === ownMembershipId;
  const staffAuthor = isStaff(message.author.role);
  return (
    <li className="flex gap-3">
      <Avatar className="size-8">
        <AvatarFallback className={cn('text-xs', staffAuthor && 'bg-primary/10 text-primary')}>
          {initials(message.author.user.name)}
        </AvatarFallback>
      </Avatar>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          <span className="font-medium">{own ? 'You' : message.author.user.name}</span>
          {staffAuthor && <RoleBadge role={message.author.role} />}
          <time
            className="text-xs text-muted-foreground"
            dateTime={message.createdAt}
            title={formatDateTime(message.createdAt)}
            suppressHydrationWarning
          >
            {formatRelative(message.createdAt)}
          </time>
        </div>
        <div
          className={cn(
            'rounded-lg border px-3 py-2 text-sm whitespace-pre-wrap break-words',
            staffAuthor ? 'bg-primary/5' : 'bg-muted/40',
          )}
        >
          {message.body}
        </div>
      </div>
    </li>
  );
}

function ReplyForm({ orgId, ticketId }: { orgId: string; ticketId: string }) {
  const send = useSendMessage(orgId, ticketId);
  const form = useForm<MessageValues>({ resolver: zodResolver(messageSchema), defaultValues: { body: '' } });
  const error = form.formState.errors.body;

  const submit = form.handleSubmit(async ({ body }) => {
    try {
      await send.mutateAsync(body);
      form.reset({ body: '' });
    } catch (err) {
      form.setError('body', { message: err instanceof Error ? err.message : 'Could not send message' });
    }
  });

  return (
    <form onSubmit={submit} noValidate className="space-y-2">
      <Field data-invalid={!!error}>
        <Textarea
          rows={3}
          placeholder="Write a reply… (Ctrl+Enter to send)"
          aria-label="Reply"
          aria-invalid={!!error}
          {...form.register('body')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void submit();
          }}
        />
        <FieldError errors={[error]} />
      </Field>
      <div className="flex justify-end">
        <Button type="submit" disabled={send.isPending}>
          {send.isPending ? <Loader2 className="animate-spin" /> : <Send />}
          Send reply
        </Button>
      </div>
    </form>
  );
}

function TicketProperties({ ticket }: { ticket: TicketDto }) {
  const membership = useMembership();
  const orgId = membership.organization.id;
  const canManage = isManager(membership.role);
  // Mirrors the API rule; the server remains the source of truth.
  const canUpdate = canManage || (membership.role === 'AGENT' && ticket.assignee?.id === membership.id);
  const members = useMembers(orgId, canManage);
  const update = useUpdateTicket(orgId, ticket.id);

  const apply = (change: Parameters<typeof update.mutate>[0], success: string) =>
    update.mutate(change, {
      onSuccess: () => toast.success(success),
      onError: (error) => toast.error(error.message),
    });

  const staff = (members.data ?? []).filter((m) => isStaff(m.role));

  return (
    <Card>
      <CardHeader>
        <CardTitle>Details</CardTitle>
        {!canUpdate && isStaff(membership.role) && (
          <CardDescription>Only the assigned agent or an admin can change this ticket.</CardDescription>
        )}
      </CardHeader>
      <CardContent className="grid gap-4">
        <Property label="Status">
          {canUpdate ? (
            <Select
              value={ticket.status}
              disabled={update.isPending}
              onValueChange={(status) => apply({ status: status as TicketStatus }, `Status set to ${STATUS_LABELS[status as TicketStatus]}`)}
            >
              <SelectTrigger aria-label="Status" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TICKET_STATUSES.map((s) => (
                  <SelectItem key={s} value={s}>
                    {STATUS_LABELS[s]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <StatusBadge status={ticket.status} />
          )}
        </Property>
        <Property label="Priority">
          {canUpdate ? (
            <Select
              value={ticket.priority}
              disabled={update.isPending}
              onValueChange={(priority) =>
                apply({ priority: priority as TicketPriority }, `Priority set to ${PRIORITY_LABELS[priority as TicketPriority]}`)
              }
            >
              <SelectTrigger aria-label="Priority" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TICKET_PRIORITIES.map((p) => (
                  <SelectItem key={p} value={p}>
                    {PRIORITY_LABELS[p]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <PriorityLabel priority={ticket.priority} />
          )}
        </Property>
        <Property label="Assignee">
          {canManage ? (
            <Select
              value={ticket.assignee?.id ?? UNASSIGNED}
              disabled={update.isPending || members.isPending}
              onValueChange={(id) =>
                apply({ assigneeMembershipId: id === UNASSIGNED ? null : id }, id === UNASSIGNED ? 'Ticket unassigned' : 'Assignee updated')
              }
            >
              <SelectTrigger aria-label="Assignee" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={UNASSIGNED}>Unassigned</SelectItem>
                {/* Keep the current assignee selectable while the member list loads. */}
                {ticket.assignee && !staff.some((m) => m.id === ticket.assignee!.id) && (
                  <SelectItem value={ticket.assignee.id}>{ticket.assignee.user.name}</SelectItem>
                )}
                {staff.map((m) => (
                  <SelectItem key={m.id} value={m.id}>
                    {m.user.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <span className="text-sm">{ticket.assignee?.user.name ?? 'Unassigned'}</span>
          )}
        </Property>
        <Separator />
        <Property label="Requester">
          <span className="text-sm">
            {ticket.requester.user.name}
            <span className="block text-xs text-muted-foreground">{ticket.requester.user.email}</span>
          </span>
        </Property>
        <Property label="Created">
          <span className="text-sm">{formatDateTime(ticket.createdAt)}</span>
        </Property>
        <Property label="Last updated">
          <span className="text-sm">{formatDateTime(ticket.updatedAt)}</span>
        </Property>
      </CardContent>
    </Card>
  );
}

export function TicketDetail({ ticketId }: { ticketId: string }) {
  const membership = useMembership();
  const orgId = membership.organization.id;
  const ticket = useTicket(orgId, ticketId);
  const messages = useMessages(orgId, ticketId);
  const endRef = useRef<HTMLDivElement>(null);
  const messageCount = messages.data?.length ?? 0;
  useTicketRealtime(orgId, ticketId);

  useEffect(() => {
    if (messageCount > 0) endRef.current?.scrollIntoView({ block: 'nearest' });
  }, [messageCount]);

  const backLink = (
    <Button asChild variant="ghost" size="sm" className="-ml-2 w-fit">
      <Link href={`/orgs/${orgId}/tickets`}>
        <ArrowLeft /> Back to tickets
      </Link>
    </Button>
  );

  if (ticket.isPending) {
    return (
      <div className="space-y-4" aria-busy="true">
        {backLink}
        <Skeleton className="h-9 w-2/3" />
        <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
          <Skeleton className="h-96" />
          <Skeleton className="h-80" />
        </div>
      </div>
    );
  }

  if (ticket.isError) {
    const notFound = ticket.error instanceof ApiError && ticket.error.status === 404;
    return (
      <>
        {backLink}
        <Card>
          {notFound ? (
            <EmptyState icon={SearchX} title="Ticket not found" description="It does not exist or you do not have access to it." />
          ) : (
            <ErrorState error={ticket.error} onRetry={() => ticket.refetch()} />
          )}
        </Card>
      </>
    );
  }

  const t = ticket.data;
  return (
    <>
      <div className="space-y-2">
        {backLink}
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-sm text-muted-foreground">#{t.number}</span>
          <StatusBadge status={t.status} />
          <PriorityLabel priority={t.priority} />
          {t.slaBreachedAt && (
            <Badge variant="destructive" title={`SLA deadline passed ${formatDateTime(t.slaBreachedAt)}`}>
              <AlarmClock /> SLA breached
            </Badge>
          )}
        </div>
        <h1 className="text-2xl font-semibold tracking-tight break-words">{t.title}</h1>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[1fr_300px]">
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardDescription>
                Opened by <span className="font-medium text-foreground">{t.requester.user.name}</span>{' '}
                <span suppressHydrationWarning>{formatRelative(t.createdAt)}</span>
              </CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-sm whitespace-pre-wrap break-words">{t.description}</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Conversation</CardTitle>
            </CardHeader>
            <CardContent className="space-y-6">
              {messages.isPending ? (
                <div className="space-y-3">
                  <Skeleton className="h-16" />
                  <Skeleton className="h-16" />
                </div>
              ) : messages.isError ? (
                <ErrorState error={messages.error} onRetry={() => messages.refetch()} className="py-6" />
              ) : messages.data.length === 0 ? (
                <EmptyState icon={MessagesSquare} title="No messages yet" description="Start the conversation below." className="py-6" />
              ) : (
                <ol className="space-y-5" aria-label="Messages">
                  {messages.data.map((m) => (
                    <MessageItem key={m.id} message={m} ownMembershipId={membership.id} />
                  ))}
                </ol>
              )}
              <div ref={endRef} />
              <Separator />
              <ReplyForm orgId={orgId} ticketId={t.id} />
            </CardContent>
          </Card>
          <TicketAttachments ticketId={t.id} />
        </div>
        <TicketProperties ticket={t} />
      </div>
    </>
  );
}

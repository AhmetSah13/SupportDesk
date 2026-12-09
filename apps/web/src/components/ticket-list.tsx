'use client';

import { ChevronLeft, ChevronRight, SearchX, Search, Ticket as TicketIcon, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { isStaff, TICKET_PRIORITIES, TICKET_STATUSES, type SortOrder, type TicketSortField } from '@supportdesk/shared';
import { EmptyState, ErrorState, PageHeader } from '@/components/states';
import { NewTicketDialog } from '@/components/ticket-form-dialog';
import { PriorityLabel, StatusBadge } from '@/components/ticket-badges';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatDateTime, formatRelative, PRIORITY_LABELS, STATUS_LABELS } from '@/lib/format';
import { useMembership } from '@/lib/org-context';
import { useMembers, useTickets } from '@/lib/queries';
import { parseTicketParams, toSearchParams, type TicketListParams } from '@/lib/ticket-params';
import { cn } from '@/lib/utils';

const ALL = 'all';
const SEARCH_DEBOUNCE_MS = 300;
const PAGE_SIZES = [10, 20, 50] as const;

const SORT_OPTIONS: { value: string; label: string; sort: TicketSortField; order: SortOrder }[] = [
  { value: 'createdAt:desc', label: 'Newest first', sort: 'createdAt', order: 'desc' },
  { value: 'createdAt:asc', label: 'Oldest first', sort: 'createdAt', order: 'asc' },
  { value: 'updatedAt:desc', label: 'Recently updated', sort: 'updatedAt', order: 'desc' },
  { value: 'priority:desc', label: 'Priority: high to low', sort: 'priority', order: 'desc' },
  { value: 'status:asc', label: 'Status', sort: 'status', order: 'asc' },
  { value: 'number:desc', label: 'Ticket number', sort: 'number', order: 'desc' },
];

function FilterSelect({
  label,
  value,
  onChange,
  options,
  className,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  className?: string;
}) {
  return (
    <Select value={value || ALL} onValueChange={(v) => onChange(v === ALL ? '' : v)}>
      <SelectTrigger aria-label={label} className={cn('w-full sm:w-40', className)}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function TableSkeleton({ rows }: { rows: number }) {
  return (
    <div className="space-y-2 p-4" aria-busy="true">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-10 w-full" />
      ))}
    </div>
  );
}

export function TicketList() {
  const membership = useMembership();
  const orgId = membership.organization.id;
  const staff = isStaff(membership.role);
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const params = parseTicketParams(searchParams);
  const tickets = useTickets(orgId, params);
  const members = useMembers(orgId, staff);

  const [search, setSearch] = useState(params.q);

  const update = (patch: Partial<TicketListParams>) => {
    // Any filter change returns to the first page.
    const next = { ...params, page: 1, ...patch };
    const query = toSearchParams(next).toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };

  useEffect(() => {
    if (search.trim() === params.q) return;
    const timer = setTimeout(() => update({ q: search.trim() }), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only react to typing
  }, [search]);

  const filtered =
    params.q !== '' || params.status !== '' || params.priority !== '' || params.assignee !== '';
  const clearFilters = () => {
    setSearch('');
    update({ q: '', status: '', priority: '', assignee: '' });
  };

  const assigneeOptions = [
    { value: ALL, label: 'Any assignee' },
    { value: 'me', label: 'Assigned to me' },
    { value: 'unassigned', label: 'Unassigned' },
    ...(members.data ?? [])
      .filter((m) => isStaff(m.role) && m.id !== membership.id)
      .map((m) => ({ value: m.id, label: m.user.name })),
  ];

  const data = tickets.data;
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const firstRow = data && data.total > 0 ? (data.page - 1) * data.pageSize + 1 : 0;
  const lastRow = data ? Math.min(data.page * data.pageSize, data.total) : 0;

  let body: React.ReactNode;
  if (tickets.isPending) {
    body = <TableSkeleton rows={Math.min(params.pageSize, 8)} />;
  } else if (tickets.isError) {
    body = <ErrorState error={tickets.error} onRetry={() => tickets.refetch()} />;
  } else if (data!.items.length === 0) {
    body = filtered ? (
      <EmptyState
        icon={SearchX}
        title="No matching tickets"
        description="Try a different search term or clear the filters."
        action={<Button variant="outline" onClick={clearFilters}>Clear filters</Button>}
      />
    ) : (
      <EmptyState
        icon={TicketIcon}
        title="No tickets yet"
        description={staff ? 'New support requests will show up here.' : 'Create a ticket to contact the support team.'}
      />
    );
  } else {
    body = (
      <Table className={cn(tickets.isPlaceholderData && 'opacity-60 transition-opacity')}>
        <TableHeader>
          <TableRow>
            <TableHead className="w-16 pl-4">#</TableHead>
            <TableHead>Title</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="hidden md:table-cell">Priority</TableHead>
            <TableHead className="hidden lg:table-cell">Assignee</TableHead>
            <TableHead className="hidden sm:table-cell pr-4 text-right">Updated</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {data!.items.map((t) => (
            <TableRow key={t.id} className="relative">
              <TableCell className="pl-4 font-mono text-xs text-muted-foreground">{t.number}</TableCell>
              <TableCell className="max-w-0 w-full">
                {/* The stretched link makes the whole row clickable while staying a real link. */}
                <Link
                  href={`/orgs/${orgId}/tickets/${t.id}`}
                  className="block truncate font-medium after:absolute after:inset-0 hover:underline"
                >
                  {t.title}
                </Link>
                <span className="block truncate text-xs text-muted-foreground">{t.requester.user.name}</span>
              </TableCell>
              <TableCell>
                <StatusBadge status={t.status} />
              </TableCell>
              <TableCell className="hidden md:table-cell">
                <PriorityLabel priority={t.priority} />
              </TableCell>
              <TableCell className="hidden lg:table-cell text-sm">
                {t.assignee?.user.name ?? <span className="text-muted-foreground">Unassigned</span>}
              </TableCell>
              <TableCell
                className="hidden sm:table-cell pr-4 text-right text-xs text-muted-foreground"
                title={formatDateTime(t.updatedAt)}
                suppressHydrationWarning
              >
                {formatRelative(t.updatedAt)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    );
  }

  return (
    <>
      <PageHeader
        title={staff ? 'Tickets' : 'My tickets'}
        description={staff ? 'All support requests in this organization.' : 'Support requests you have opened.'}
        actions={<NewTicketDialog orgId={orgId} />}
      />

      <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search title, description or #number"
            aria-label="Search tickets"
            className="pl-8"
          />
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          <FilterSelect
            label="Filter by status"
            value={params.status}
            onChange={(v) => update({ status: v as TicketListParams['status'] })}
            options={[{ value: ALL, label: 'Any status' }, ...TICKET_STATUSES.map((s) => ({ value: s, label: STATUS_LABELS[s] }))]}
          />
          <FilterSelect
            label="Filter by priority"
            value={params.priority}
            onChange={(v) => update({ priority: v as TicketListParams['priority'] })}
            options={[{ value: ALL, label: 'Any priority' }, ...TICKET_PRIORITIES.map((p) => ({ value: p, label: PRIORITY_LABELS[p] }))]}
          />
          {staff && (
            <FilterSelect
              label="Filter by assignee"
              value={params.assignee}
              onChange={(v) => update({ assignee: v })}
              options={assigneeOptions}
            />
          )}
          <Select
            value={`${params.sort}:${params.order}`}
            onValueChange={(v) => {
              const option = SORT_OPTIONS.find((o) => o.value === v);
              if (option) update({ sort: option.sort, order: option.order });
            }}
          >
            <SelectTrigger aria-label="Sort tickets" className="w-full sm:w-48">
              <SelectValue placeholder="Sort" />
            </SelectTrigger>
            <SelectContent>
              {SORT_OPTIONS.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {filtered && (
            <Button variant="ghost" onClick={clearFilters}>
              <X /> Clear
            </Button>
          )}
        </div>
      </div>

      <Card className="gap-0 py-0">
        {body}
        {data && data.total > 0 && (
          <div className="flex flex-col gap-2 border-t px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between">
            <p className="text-muted-foreground">
              Showing <span className="font-medium text-foreground">{firstRow}–{lastRow}</span> of{' '}
              <span className="font-medium text-foreground">{data.total}</span>
            </p>
            <div className="flex items-center gap-2">
              <Select value={String(params.pageSize)} onValueChange={(v) => update({ pageSize: Number(v) })}>
                <SelectTrigger aria-label="Rows per page" className="w-28">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PAGE_SIZES.map((size) => (
                    <SelectItem key={size} value={String(size)}>
                      {size} / page
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                variant="outline"
                size="icon"
                aria-label="Previous page"
                disabled={params.page <= 1}
                onClick={() => update({ page: params.page - 1 })}
              >
                <ChevronLeft />
              </Button>
              <span className="tabular-nums text-muted-foreground">
                {params.page} / {totalPages}
              </span>
              <Button
                variant="outline"
                size="icon"
                aria-label="Next page"
                disabled={params.page >= totalPages}
                onClick={() => update({ page: params.page + 1 })}
              >
                <ChevronRight />
              </Button>
            </div>
          </div>
        )}
      </Card>
    </>
  );
}


'use client';

import { CircleDot, Inbox, ListChecks, UserX } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, XAxis, YAxis } from 'recharts';
import { isStaff, type CountBucket, type TicketPriority, type TicketStatus } from '@supportdesk/shared';
import { EmptyState, ErrorState, PageHeader } from '@/components/states';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/ui/chart';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { TREND_DAYS_OPTIONS } from '@/lib/dashboard-query';
import { PRIORITY_LABELS, STATUS_LABELS } from '@/lib/format';
import { useMembership } from '@/lib/org-context';
import { useDashboard } from '@/lib/queries';

const trendConfig = {
  created: { label: 'Created', color: 'var(--chart-1)' },
  resolved: { label: 'Resolved', color: 'var(--chart-2)' },
} satisfies ChartConfig;

const STATUS_COLORS: Record<TicketStatus, string> = {
  OPEN: 'var(--chart-1)',
  IN_PROGRESS: 'var(--chart-3)',
  RESOLVED: 'var(--chart-2)',
  CLOSED: 'var(--muted-foreground)',
};

const PRIORITY_COLORS: Record<TicketPriority, string> = {
  LOW: 'var(--muted-foreground)',
  MEDIUM: 'var(--chart-1)',
  HIGH: 'var(--chart-3)',
  URGENT: 'var(--chart-5)',
};

const workloadConfig = {
  open: { label: 'Open', color: 'var(--chart-1)' },
  inProgress: { label: 'In progress', color: 'var(--chart-3)' },
} satisfies ChartConfig;

const countConfig = { count: { label: 'Tickets' } } satisfies ChartConfig;

const dayLabel = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en', { month: 'short', day: 'numeric', timeZone: 'UTC' });

function Kpi({ label, value, icon: Icon, hint }: { label: string; value: number; icon: typeof Inbox; hint: string }) {
  return (
    <Card>
      <CardHeader>
        <CardDescription className="flex items-center justify-between">
          {label}
          <Icon className="size-4" />
        </CardDescription>
        <CardTitle className="text-3xl font-semibold tabular-nums">{value}</CardTitle>
      </CardHeader>
      <CardContent className="text-xs text-muted-foreground">{hint}</CardContent>
    </Card>
  );
}

function BucketBarChart<K extends string>({
  data,
  labels,
  colors,
}: {
  data: CountBucket<K>[];
  labels: Record<K, string>;
  colors: Record<K, string>;
}) {
  const rows = data.map((bucket) => ({ name: labels[bucket.key], key: bucket.key, count: bucket.count }));
  return (
    <ChartContainer config={countConfig} className="h-56 w-full">
      <BarChart data={rows} layout="vertical" margin={{ left: 8, right: 16 }}>
        <CartesianGrid horizontal={false} />
        <XAxis type="number" allowDecimals={false} tickLine={false} axisLine={false} />
        <YAxis type="category" dataKey="name" tickLine={false} axisLine={false} width={84} />
        <ChartTooltip cursor={false} content={<ChartTooltipContent hideIndicator />} />
        <Bar dataKey="count" radius={4}>
          {rows.map((row) => (
            <Cell key={row.key} fill={colors[row.key]} />
          ))}
        </Bar>
      </BarChart>
    </ChartContainer>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-28" />
        ))}
      </div>
      <Skeleton className="h-80" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-72" />
        <Skeleton className="h-72" />
      </div>
    </div>
  );
}

export function DashboardView({ days }: { days: number }) {
  const membership = useMembership();
  const orgId = membership.organization.id;
  const staff = isStaff(membership.role);
  const router = useRouter();
  const pathname = usePathname();
  const dashboard = useDashboard(orgId, days, staff);

  const rangePicker = (
    <Select value={String(days)} onValueChange={(value) => router.replace(`${pathname}?days=${value}`, { scroll: false })}>
      <SelectTrigger className="w-36" aria-label="Date range">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {TREND_DAYS_OPTIONS.map((option) => (
          <SelectItem key={option} value={String(option)}>
            Last {option} days
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  const header = (
    <PageHeader
      title="Dashboard"
      description={staff ? `Support activity in ${membership.organization.name}` : 'Overview of your support requests'}
      actions={rangePicker}
    />
  );

  if (dashboard.isPending) return (<>{header}<DashboardSkeleton /></>);
  if (dashboard.isError) {
    return (<>{header}<Card><ErrorState error={dashboard.error} onRetry={() => dashboard.refetch()} /></Card></>);
  }

  const { dashboardSummary: summary, ticketTrend: trend, agentWorkload } = dashboard.data;
  const resolvedInRange = trend.reduce((sum, point) => sum + point.resolved, 0);
  const createdInRange = trend.reduce((sum, point) => sum + point.created, 0);

  if (summary.total === 0) {
    return (
      <>
        {header}
        <Card>
          <EmptyState
            title="No tickets yet"
            description="Charts appear once the first support requests come in."
            action={<Link className="text-sm font-medium underline underline-offset-4" href={`/orgs/${orgId}/tickets`}>Go to tickets</Link>}
          />
        </Card>
      </>
    );
  }

  return (
    <>
      {header}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Kpi label="Total tickets" value={summary.total} icon={Inbox} hint={staff ? 'All time, this organization' : 'All time, requested by you'} />
        <Kpi label="Open" value={summary.open} icon={CircleDot} hint="Open or in progress" />
        <Kpi label="Unassigned" value={summary.unassigned} icon={UserX} hint="Open tickets waiting for an agent" />
        <Kpi label={`Resolved (${days}d)`} value={resolvedInRange} icon={ListChecks} hint={`${createdInRange} created in the same period`} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Created vs. resolved</CardTitle>
          <CardDescription>Daily ticket volume over the last {days} days (UTC)</CardDescription>
        </CardHeader>
        <CardContent>
          <ChartContainer config={trendConfig} className="h-72 w-full">
            <AreaChart data={trend} margin={{ left: 0, right: 8 }}>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="date" tickLine={false} axisLine={false} tickMargin={8} minTickGap={24} tickFormatter={dayLabel} />
              <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={28} />
              <ChartTooltip content={<ChartTooltipContent labelFormatter={(value) => dayLabel(String(value))} />} />
              <ChartLegend content={<ChartLegendContent />} />
              <Area dataKey="created" type="monotone" stroke="var(--color-created)" fill="var(--color-created)" fillOpacity={0.12} strokeWidth={2} />
              <Area dataKey="resolved" type="monotone" stroke="var(--color-resolved)" fill="var(--color-resolved)" fillOpacity={0.12} strokeWidth={2} />
            </AreaChart>
          </ChartContainer>
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>By status</CardTitle>
            <CardDescription>Current status of all visible tickets</CardDescription>
          </CardHeader>
          <CardContent>
            <BucketBarChart data={summary.byStatus} labels={STATUS_LABELS} colors={STATUS_COLORS} />
          </CardContent>
        </Card>
        {staff && agentWorkload ? (
          <Card>
            <CardHeader>
              <CardTitle>Agent workload</CardTitle>
              <CardDescription>Active tickets assigned to each staff member</CardDescription>
            </CardHeader>
            <CardContent>
              {agentWorkload.length === 0 ? (
                <EmptyState title="No staff members" className="py-8" />
              ) : (
                <ChartContainer config={workloadConfig} className="h-56 w-full">
                  <BarChart data={agentWorkload} layout="vertical" margin={{ left: 8, right: 16 }}>
                    <CartesianGrid horizontal={false} />
                    <XAxis type="number" allowDecimals={false} tickLine={false} axisLine={false} />
                    <YAxis type="category" dataKey="name" tickLine={false} axisLine={false} width={110} />
                    <ChartTooltip cursor={false} content={<ChartTooltipContent />} />
                    <ChartLegend content={<ChartLegendContent />} />
                    <Bar dataKey="open" stackId="load" fill="var(--color-open)" />
                    <Bar dataKey="inProgress" stackId="load" fill="var(--color-inProgress)" radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ChartContainer>
              )}
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardHeader>
              <CardTitle>By priority</CardTitle>
              <CardDescription>Priority of your tickets</CardDescription>
            </CardHeader>
            <CardContent>
              <BucketBarChart data={summary.byPriority} labels={PRIORITY_LABELS} colors={PRIORITY_COLORS} />
            </CardContent>
          </Card>
        )}
      </div>
    </>
  );
}

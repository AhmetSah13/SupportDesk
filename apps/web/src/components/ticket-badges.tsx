import type { Role, TicketPriority, TicketStatus } from '@supportdesk/shared';
import { Badge } from '@/components/ui/badge';
import { PRIORITY_LABELS, ROLE_LABELS, STATUS_LABELS } from '@/lib/format';
import { cn } from '@/lib/utils';

// Status/priority colors are semantic and shared by badges and charts.
const STATUS_STYLES: Record<TicketStatus, string> = {
  OPEN: 'bg-sky-500/10 text-sky-700 dark:text-sky-300',
  IN_PROGRESS: 'bg-amber-500/10 text-amber-700 dark:text-amber-300',
  RESOLVED: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  CLOSED: 'bg-muted text-muted-foreground',
};

const PRIORITY_STYLES: Record<TicketPriority, string> = {
  LOW: 'text-muted-foreground',
  MEDIUM: 'text-foreground',
  HIGH: 'text-orange-700 dark:text-orange-300',
  URGENT: 'text-red-700 dark:text-red-300',
};

const PRIORITY_DOT: Record<TicketPriority, string> = {
  LOW: 'bg-muted-foreground/50',
  MEDIUM: 'bg-sky-500',
  HIGH: 'bg-orange-500',
  URGENT: 'bg-red-500',
};

export function StatusBadge({ status }: { status: TicketStatus }) {
  return (
    <Badge variant="secondary" className={cn('border-transparent font-medium', STATUS_STYLES[status])}>
      {STATUS_LABELS[status]}
    </Badge>
  );
}

export function PriorityLabel({ priority }: { priority: TicketPriority }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-sm', PRIORITY_STYLES[priority])}>
      <span className={cn('size-2 rounded-full', PRIORITY_DOT[priority])} aria-hidden />
      {PRIORITY_LABELS[priority]}
    </span>
  );
}

export function RoleBadge({ role }: { role: Role }) {
  return (
    <Badge variant={role === 'OWNER' ? 'default' : role === 'CUSTOMER' ? 'outline' : 'secondary'}>
      {ROLE_LABELS[role]}
    </Badge>
  );
}

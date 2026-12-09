'use client';

import { useQueryClient } from '@tanstack/react-query';
import {
  BookOpen,
  Building2,
  ChevronsUpDown,
  Headset,
  LayoutDashboard,
  LogOut,
  Menu,
  Monitor,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Sun,
  Ticket,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useTheme } from 'next-themes';
import { useEffect } from 'react';
import { isStaff, type MembershipDto } from '@supportdesk/shared';
import { EmptyState, ErrorState } from '@/components/states';
import { RoleBadge } from '@/components/ticket-badges';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/lib/auth-context';
import { initials, ROLE_LABELS } from '@/lib/format';
import { OrgContext } from '@/lib/org-context';
import { RealtimeProvider } from '@/lib/realtime';
import { useMemberships } from '@/lib/queries';
import { isOtherOrgKey } from '@/lib/query-keys';
import { useUiStore } from '@/lib/ui-store';
import { cn } from '@/lib/utils';

const ORG_SECTIONS = ['dashboard', 'tickets', 'members'] as const;

function navItems(membership: MembershipDto) {
  const base = `/orgs/${membership.organization.id}`;
  return [
    { href: `${base}/dashboard`, label: 'Dashboard', icon: LayoutDashboard },
    { href: `${base}/tickets`, label: 'Tickets', icon: Ticket },
    { href: `${base}/kb`, label: 'Knowledge base', icon: BookOpen },
    ...(isStaff(membership.role) ? [{ href: `${base}/members`, label: 'Members', icon: Users }] : []),
  ];
}

function Brand({ collapsed }: { collapsed?: boolean }) {
  return (
    <Link href="/orgs" className="flex items-center gap-2 px-2 font-semibold tracking-tight">
      <span className="flex size-7 items-center justify-center rounded-md bg-primary text-primary-foreground">
        <Headset className="size-4" />
      </span>
      {!collapsed && <span>SupportDesk</span>}
    </Link>
  );
}

function OrgSwitcher({ active, memberships }: { active: MembershipDto; memberships: MembershipDto[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const section = ORG_SECTIONS.find((s) => pathname.split('/')[3] === s) ?? 'dashboard';

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" className="h-auto w-full justify-between px-2.5 py-2" aria-label="Switch organization">
          <span className="flex min-w-0 flex-col items-start text-left">
            <span className="w-full truncate text-sm font-medium">{active.organization.name}</span>
            <span className="text-xs text-muted-foreground">{ROLE_LABELS[active.role]}</span>
          </span>
          <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuLabel>Organizations</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={active.organization.id}
          onValueChange={(orgId) => router.push(`/orgs/${orgId}/${section}`)}
        >
          {memberships.map((m) => (
            <DropdownMenuRadioItem key={m.id} value={m.organization.id}>
              <span className="truncate">{m.organization.name}</span>
              <span className="ml-auto text-xs text-muted-foreground">{ROLE_LABELS[m.role]}</span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/orgs">
            <Building2 /> All organizations
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function UserMenu({ collapsed }: { collapsed?: boolean }) {
  const { user, logout } = useAuth();
  const { theme, setTheme } = useTheme();
  const router = useRouter();
  if (!user) return null;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="h-auto w-full justify-start gap-2 px-2 py-1.5" aria-label="Account menu">
          <Avatar className="size-7">
            <AvatarFallback className="text-xs">{initials(user.name)}</AvatarFallback>
          </Avatar>
          {!collapsed && (
            <span className="flex min-w-0 flex-col items-start text-left">
              <span className="w-full truncate text-sm font-medium">{user.name}</span>
              <span className="w-full truncate text-xs text-muted-foreground">{user.email}</span>
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" side="top" className="w-56">
        <DropdownMenuLabel className="truncate">{user.email}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Theme</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={theme} onValueChange={setTheme}>
          <DropdownMenuRadioItem value="light">
            <Sun /> Light
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="dark">
            <Moon /> Dark
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="system">
            <Monitor /> System
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={async () => {
            await logout();
            router.replace('/login');
          }}
        >
          <LogOut /> Log out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function SidebarContent({
  active,
  memberships,
  collapsed,
  onNavigate,
}: {
  active: MembershipDto | null;
  memberships: MembershipDto[];
  collapsed?: boolean;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  return (
    <div className="flex h-full flex-col gap-4 p-3">
      <div className="flex h-9 items-center">
        <Brand collapsed={collapsed} />
      </div>
      {active && !collapsed && <OrgSwitcher active={active} memberships={memberships} />}
      <nav className="flex flex-1 flex-col gap-1" aria-label="Main">
        {active ? (
          navItems(active).map(({ href, label, icon: Icon }) => {
            const current = pathname === href || pathname.startsWith(`${href}/`);
            return (
              <Link
                key={href}
                href={href}
                onClick={onNavigate}
                title={collapsed ? label : undefined}
                aria-current={current ? 'page' : undefined}
                className={cn(
                  'flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground',
                  current && 'bg-muted text-foreground',
                  collapsed && 'justify-center px-0',
                )}
              >
                <Icon className="size-4" />
                {!collapsed && label}
              </Link>
            );
          })
        ) : (
          <Link
            href="/orgs"
            onClick={onNavigate}
            className="flex items-center gap-2.5 rounded-md bg-muted px-2.5 py-2 text-sm font-medium"
          >
            <Building2 className="size-4" />
            {!collapsed && 'Organizations'}
          </Link>
        )}
      </nav>
      <UserMenu collapsed={collapsed} />
    </div>
  );
}

function ShellSkeleton() {
  return (
    <div className="flex min-h-svh">
      <div className="hidden w-64 border-r p-3 md:block">
        <Skeleton className="h-8 w-32" />
        <Skeleton className="mt-6 h-12 w-full" />
        <Skeleton className="mt-4 h-8 w-full" />
        <Skeleton className="mt-2 h-8 w-full" />
      </div>
      <div className="flex-1 space-y-4 p-6">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-64 w-full" />
      </div>
    </div>
  );
}

/**
 * Authenticated application frame. With `orgId` it resolves the caller's
 * membership for that organization and provides it to the page; the API
 * enforces membership regardless of what the UI shows.
 */
export function AppShell({ orgId, children }: { orgId?: string; children: React.ReactNode }) {
  const { status } = useAuth();
  const router = useRouter();
  const queryClient = useQueryClient();
  const memberships = useMemberships();
  const { sidebarCollapsed, toggleSidebar, mobileNavOpen, setMobileNavOpen } = useUiStore();

  useEffect(() => {
    if (status === 'anonymous') router.replace('/login');
  }, [status, router]);

  // Tenant cache hygiene: when the active organization changes, drop every
  // cached entry of other organizations so no tenant's data outlives the switch.
  useEffect(() => {
    if (!orgId) return;
    queryClient.removeQueries({ predicate: (query) => isOtherOrgKey(query.queryKey, orgId) });
  }, [orgId, queryClient]);

  if (status !== 'authenticated') return <ShellSkeleton />;
  if (memberships.isPending) return <ShellSkeleton />;

  const list = memberships.data ?? [];
  const active = orgId ? (list.find((m) => m.organization.id === orgId) ?? null) : null;

  let content: React.ReactNode = children;
  if (memberships.isError) {
    content = <ErrorState error={memberships.error} onRetry={() => memberships.refetch()} />;
  } else if (orgId && !active) {
    content = (
      <EmptyState
        icon={Building2}
        title="Organization not found"
        description="It does not exist or you are not a member."
        action={
          <Button asChild variant="outline">
            <Link href="/orgs">Back to organizations</Link>
          </Button>
        }
      />
    );
  } else if (active) {
    // Keyed by organization: switching remounts the page tree, so no component
    // state (form drafts, local filters) carries over between tenants.
    content = (
      <OrgContext.Provider value={active} key={active.organization.id}>
        <RealtimeProvider orgId={active.organization.id}>{children}</RealtimeProvider>
      </OrgContext.Provider>
    );
  }

  return (
    <div className="flex min-h-svh bg-background">
      <aside
        className={cn(
          'sticky top-0 hidden h-svh shrink-0 border-r bg-sidebar transition-[width] md:block',
          sidebarCollapsed ? 'w-16' : 'w-64',
        )}
      >
        <SidebarContent active={active} memberships={list} collapsed={sidebarCollapsed} />
      </aside>
      <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
        <SheetContent side="left" className="w-72 p-0">
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <SheetDescription className="sr-only">Main navigation and organization switcher</SheetDescription>
          <SidebarContent active={active} memberships={list} onNavigate={() => setMobileNavOpen(false)} />
        </SheetContent>
      </Sheet>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-10 flex h-14 items-center gap-2 border-b bg-background/80 px-4 backdrop-blur md:px-6">
          <Button
            variant="ghost"
            size="icon"
            className="md:hidden"
            aria-label="Open navigation"
            onClick={() => setMobileNavOpen(true)}
          >
            <Menu />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="hidden md:inline-flex"
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            onClick={toggleSidebar}
          >
            {sidebarCollapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
          </Button>
          {active && (
            <div className="flex min-w-0 items-center gap-2 text-sm">
              <span className="truncate font-medium">{active.organization.name}</span>
              <RoleBadge role={active.role} />
            </div>
          )}
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 space-y-6 p-4 md:p-6">{content}</main>
      </div>
    </div>
  );
}

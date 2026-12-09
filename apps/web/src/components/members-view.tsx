'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { Loader2, Lock, Trash2, UserPlus, Users } from 'lucide-react';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { isManager, isStaff, ROLES, type MemberDto, type Role } from '@supportdesk/shared';
import { EmptyState, ErrorState, PageHeader } from '@/components/states';
import { RoleBadge } from '@/components/ticket-badges';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ApiError } from '@/lib/api';
import { initials, ROLE_LABELS } from '@/lib/format';
import { useMembership } from '@/lib/org-context';
import { useAddMember, useMembers, useRemoveMember, useUpdateMemberRole } from '@/lib/queries';
import { memberSchema, type MemberValues } from '@/lib/schemas';

// UI mirror of the API rules (OrganizationsService); the API stays authoritative.
const grantableRoles = (actor: Role): readonly Role[] => (actor === 'OWNER' ? ROLES : ROLES.filter((r) => r !== 'OWNER'));
const canManageTarget = (actor: Role, target: Role): boolean => isManager(actor) && (target !== 'OWNER' || actor === 'OWNER');

function friendlyError(error: Error): string {
  if (error instanceof ApiError && error.status === 409 && /constraint/i.test(error.message)) {
    return 'This member has tickets or messages and cannot be removed. Change their role instead.';
  }
  return error.message;
}

function AddMemberDialog({ orgId, actorRole }: { orgId: string; actorRole: Role }) {
  const [open, setOpen] = useState(false);
  const add = useAddMember(orgId);
  const form = useForm<MemberValues>({ resolver: zodResolver(memberSchema), defaultValues: { email: '', role: 'AGENT' } });
  const { errors } = form.formState;

  const submit = form.handleSubmit(async (values) => {
    try {
      const member = await add.mutateAsync(values);
      toast.success(`${member.user.name} added as ${ROLE_LABELS[member.role]}`);
      form.reset({ email: '', role: 'AGENT' });
      setOpen(false);
    } catch (error) {
      form.setError('email', { message: error instanceof Error ? error.message : 'Could not add member' });
    }
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <UserPlus /> Add member
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add member</DialogTitle>
          <DialogDescription>Add an already registered user to this organization.</DialogDescription>
        </DialogHeader>
        <form id="add-member" onSubmit={submit} noValidate>
          <FieldGroup>
            <Field data-invalid={!!errors.email}>
              <FieldLabel htmlFor="member-email">Email</FieldLabel>
              <Input id="member-email" type="email" aria-invalid={!!errors.email} {...form.register('email')} />
              <FieldError errors={[errors.email]} />
            </Field>
            <Field>
              <FieldLabel htmlFor="member-role">Role</FieldLabel>
              <Controller
                control={form.control}
                name="role"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger id="member-role" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {grantableRoles(actorRole).map((role) => (
                        <SelectItem key={role} value={role}>
                          {ROLE_LABELS[role]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
              <FieldDescription>Agents work tickets; customers only see their own tickets.</FieldDescription>
            </Field>
          </FieldGroup>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button type="submit" form="add-member" disabled={add.isPending}>
            {add.isPending && <Loader2 className="animate-spin" />}
            Add member
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function MemberRow({ member, orgId, actor }: { member: MemberDto; orgId: string; actor: { id: string; role: Role } }) {
  const updateRole = useUpdateMemberRole(orgId);
  const remove = useRemoveMember(orgId);
  const manageable = canManageTarget(actor.role, member.role);
  const isSelf = member.id === actor.id;

  return (
    <TableRow>
      <TableCell className="pl-4">
        <div className="flex items-center gap-3">
          <Avatar className="size-8">
            <AvatarFallback className="text-xs">{initials(member.user.name)}</AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <p className="truncate font-medium">
              {member.user.name}
              {isSelf && <span className="ml-1.5 text-xs font-normal text-muted-foreground">(you)</span>}
            </p>
            <p className="truncate text-xs text-muted-foreground">{member.user.email}</p>
          </div>
        </div>
      </TableCell>
      <TableCell>
        {manageable ? (
          <Select
            value={member.role}
            disabled={updateRole.isPending}
            onValueChange={(role) =>
              updateRole.mutate(
                { membershipId: member.id, role: role as Role },
                {
                  onSuccess: (m) => toast.success(`${m.user.name} is now ${ROLE_LABELS[m.role]}`),
                  onError: (error) => toast.error(friendlyError(error)),
                },
              )
            }
          >
            <SelectTrigger aria-label={`Role of ${member.user.name}`} className="w-32">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {grantableRoles(actor.role).map((role) => (
                <SelectItem key={role} value={role}>
                  {ROLE_LABELS[role]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <RoleBadge role={member.role} />
        )}
      </TableCell>
      <TableCell className="pr-4 text-right">
        {manageable && !isSelf ? (
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="ghost" size="icon" aria-label={`Remove ${member.user.name}`}>
                <Trash2 className="text-muted-foreground" />
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Remove {member.user.name}?</AlertDialogTitle>
                <AlertDialogDescription>
                  They lose access to this organization immediately. Tickets assigned to them become unassigned.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  variant="destructive"
                  onClick={() =>
                    remove.mutate(member.id, {
                      onSuccess: () => toast.success(`${member.user.name} removed`),
                      onError: (error) => toast.error(friendlyError(error)),
                    })
                  }
                >
                  Remove
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        ) : (
          !manageable && isManager(actor.role) && (
            <Lock className="ml-auto size-4 text-muted-foreground" aria-label="Only owners can manage owners" />
          )
        )}
      </TableCell>
    </TableRow>
  );
}

export function MembersView() {
  const membership = useMembership();
  const orgId = membership.organization.id;
  const staff = isStaff(membership.role);
  const canManage = isManager(membership.role);
  const members = useMembers(orgId, staff);

  if (!staff) {
    return (
      <Card>
        <EmptyState icon={Lock} title="Members are visible to staff only" description="Ask an organization admin for access." />
      </Card>
    );
  }

  return (
    <>
      <PageHeader
        title="Members"
        description={canManage ? 'Manage who can access this organization and what they can do.' : 'People in this organization. Only owners and admins can make changes.'}
        actions={canManage && <AddMemberDialog orgId={orgId} actorRole={membership.role} />}
      />
      <Card className="gap-0 py-0">
        {members.isPending ? (
          <div className="space-y-2 p-4" aria-busy="true">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-12" />
            ))}
          </div>
        ) : members.isError ? (
          <ErrorState error={members.error} onRetry={() => members.refetch()} />
        ) : members.data.length === 0 ? (
          <EmptyState icon={Users} title="No members" />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Member</TableHead>
                <TableHead>Role</TableHead>
                <TableHead className="pr-4 text-right">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {members.data.map((m) => (
                <MemberRow key={m.id} member={m} orgId={orgId} actor={{ id: membership.id, role: membership.role }} />
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
    </>
  );
}

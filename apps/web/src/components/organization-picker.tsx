'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowRight, Building2, Loader2, Plus } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { EmptyState, ErrorState, PageHeader } from '@/components/states';
import { RoleBadge } from '@/components/ticket-badges';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldError } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useCreateOrganization, useMemberships } from '@/lib/queries';
import { organizationSchema, type OrganizationValues } from '@/lib/schemas';

function CreateOrganizationForm() {
  const router = useRouter();
  const create = useCreateOrganization();
  const form = useForm<OrganizationValues>({ resolver: zodResolver(organizationSchema), defaultValues: { name: '' } });
  const error = form.formState.errors.name;

  const submit = form.handleSubmit(async (values) => {
    try {
      const membership = await create.mutateAsync(values);
      toast.success(`Created ${membership.organization.name}`);
      router.push(`/orgs/${membership.organization.id}/dashboard`);
    } catch (err) {
      form.setError('name', { message: err instanceof Error ? err.message : 'Could not create organization' });
    }
  });

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-2 sm:flex-row sm:items-start">
      <Field data-invalid={!!error} className="flex-1">
        <Input placeholder="Organization name" aria-label="Organization name" aria-invalid={!!error} {...form.register('name')} />
        <FieldError errors={[error]} />
      </Field>
      <Button type="submit" disabled={create.isPending}>
        {create.isPending ? <Loader2 className="animate-spin" /> : <Plus />}
        Create
      </Button>
    </form>
  );
}

export function OrganizationPicker() {
  const memberships = useMemberships();

  return (
    <>
      <PageHeader title="Organizations" description="Choose a workspace or create a new one." />
      {memberships.isPending ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <Skeleton className="h-20" />
          <Skeleton className="h-20" />
        </div>
      ) : memberships.isError ? (
        <ErrorState error={memberships.error} onRetry={() => memberships.refetch()} />
      ) : memberships.data.length === 0 ? (
        <Card>
          <EmptyState
            icon={Building2}
            title="No organizations yet"
            description="Create an organization below, or ask an owner to add you by email."
          />
        </Card>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {memberships.data.map((m) => (
            <Link
              key={m.id}
              href={`/orgs/${m.organization.id}/dashboard`}
              className="group flex items-center gap-3 rounded-xl border bg-card p-4 transition-colors hover:bg-muted/50"
            >
              <span className="flex size-10 items-center justify-center rounded-lg bg-muted">
                <Building2 className="size-5 text-muted-foreground" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{m.organization.name}</span>
                <span className="block truncate text-xs text-muted-foreground">{m.organization.slug}</span>
              </span>
              <RoleBadge role={m.role} />
              <ArrowRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
            </Link>
          ))}
        </div>
      )}
      <Card>
        <CardHeader>
          <CardTitle>Create organization</CardTitle>
          <CardDescription>You become its owner and can invite registered users.</CardDescription>
        </CardHeader>
        <CardContent>
          <CreateOrganizationForm />
        </CardContent>
      </Card>
    </>
  );
}

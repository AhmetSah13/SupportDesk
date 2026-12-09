'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { Loader2, Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { TICKET_PRIORITIES } from '@supportdesk/shared';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { PRIORITY_LABELS } from '@/lib/format';
import { useCreateTicket } from '@/lib/queries';
import { ticketSchema, type TicketValues } from '@/lib/schemas';

const EMPTY_TICKET: TicketValues = { title: '', description: '', priority: 'MEDIUM' };

export function NewTicketDialog({ orgId }: { orgId: string }) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const create = useCreateTicket(orgId);
  const form = useForm<TicketValues>({ resolver: zodResolver(ticketSchema), defaultValues: EMPTY_TICKET });
  const { errors } = form.formState;

  const submit = form.handleSubmit(async (values) => {
    try {
      const ticket = await create.mutateAsync(values);
      toast.success(`Ticket #${ticket.number} created`);
      setOpen(false);
      form.reset(EMPTY_TICKET);
      router.push(`/orgs/${orgId}/tickets/${ticket.id}`);
    } catch (error) {
      form.setError('root', { message: error instanceof Error ? error.message : 'Could not create ticket' });
    }
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <Plus /> New ticket
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>New ticket</DialogTitle>
          <DialogDescription>Describe the problem; the support team will follow up in the conversation.</DialogDescription>
        </DialogHeader>
        <form id="new-ticket" onSubmit={submit} noValidate>
          <FieldGroup>
            <Field data-invalid={!!errors.title}>
              <FieldLabel htmlFor="ticket-title">Title</FieldLabel>
              <Input id="ticket-title" aria-invalid={!!errors.title} {...form.register('title')} />
              <FieldError errors={[errors.title]} />
            </Field>
            <Field data-invalid={!!errors.description}>
              <FieldLabel htmlFor="ticket-description">Description</FieldLabel>
              <Textarea
                id="ticket-description"
                rows={5}
                aria-invalid={!!errors.description}
                {...form.register('description')}
              />
              <FieldError errors={[errors.description]} />
            </Field>
            <Field>
              <FieldLabel htmlFor="ticket-priority">Priority</FieldLabel>
              <Controller
                control={form.control}
                name="priority"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger id="ticket-priority" className="w-full">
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
                )}
              />
            </Field>
            {errors.root && <p role="alert" className="text-sm text-destructive">{errors.root.message}</p>}
          </FieldGroup>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button type="submit" form="new-ticket" disabled={create.isPending}>
            {create.isPending && <Loader2 className="animate-spin" />}
            Create ticket
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

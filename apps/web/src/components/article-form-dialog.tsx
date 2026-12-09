'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { Loader2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { ARTICLE_STATUSES, type ArticleDto } from '@supportdesk/shared';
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
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useSaveArticle } from '@/lib/queries';
import { articleSchema, type ArticleValues } from '@/lib/schemas';

export const ARTICLE_STATUS_LABELS = { DRAFT: 'Draft', PUBLISHED: 'Published' } as const;

const toValues = (article?: ArticleDto): ArticleValues => ({
  title: article?.title ?? '',
  body: article?.body ?? '',
  tags: article?.tags.join(', ') ?? '',
  status: article?.status ?? 'DRAFT',
});

/** Create (no `article`) or edit a knowledge base article. Staff only; the API enforces it. */
export function ArticleFormDialog({
  orgId,
  article,
  trigger,
}: {
  orgId: string;
  article?: ArticleDto;
  trigger: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const save = useSaveArticle(orgId, article?.id);
  const form = useForm<ArticleValues>({ resolver: zodResolver(articleSchema), defaultValues: toValues(article) });
  const { errors } = form.formState;

  const submit = form.handleSubmit(async (values) => {
    try {
      const saved = await save.mutateAsync(values);
      toast.success(article ? 'Article updated' : 'Article created');
      setOpen(false);
      if (!article) {
        form.reset(toValues());
        router.push(`/orgs/${orgId}/kb/${saved.id}`);
      }
    } catch (error) {
      form.setError('root', { message: error instanceof Error ? error.message : 'Could not save article' });
    }
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) form.reset(toValues(article));
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{article ? 'Edit article' : 'New article'}</DialogTitle>
          <DialogDescription>Published articles are visible to every member, including customers.</DialogDescription>
        </DialogHeader>
        <form id="article-form" onSubmit={submit} noValidate>
          <FieldGroup>
            <Field data-invalid={!!errors.title}>
              <FieldLabel htmlFor="article-title">Title</FieldLabel>
              <Input id="article-title" aria-invalid={!!errors.title} {...form.register('title')} />
              <FieldError errors={[errors.title]} />
            </Field>
            <Field data-invalid={!!errors.body}>
              <FieldLabel htmlFor="article-body">Content</FieldLabel>
              <Textarea id="article-body" rows={10} aria-invalid={!!errors.body} {...form.register('body')} />
              <FieldError errors={[errors.body]} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-[1fr_180px]">
              <Field data-invalid={!!errors.tags}>
                <FieldLabel htmlFor="article-tags">Tags</FieldLabel>
                <Input id="article-tags" placeholder="billing, account" aria-invalid={!!errors.tags} {...form.register('tags')} />
                <FieldDescription>Comma-separated.</FieldDescription>
                <FieldError errors={[errors.tags]} />
              </Field>
              <Field>
                <FieldLabel htmlFor="article-status">Status</FieldLabel>
                <Controller
                  control={form.control}
                  name="status"
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger id="article-status" className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {ARTICLE_STATUSES.map((s) => (
                          <SelectItem key={s} value={s}>
                            {ARTICLE_STATUS_LABELS[s]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
              </Field>
            </div>
            {errors.root && <p role="alert" className="text-sm text-destructive">{errors.root.message}</p>}
          </FieldGroup>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button type="submit" form="article-form" disabled={save.isPending}>
            {save.isPending && <Loader2 className="animate-spin" />}
            {article ? 'Save changes' : 'Create article'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

'use client';

import { ArrowLeft, Pencil, SearchX, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { isStaff } from '@supportdesk/shared';
import { ARTICLE_STATUS_LABELS, ArticleFormDialog } from '@/components/article-form-dialog';
import { EmptyState, ErrorState } from '@/components/states';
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
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { useMembership } from '@/lib/org-context';
import { useArticle, useDeleteArticle } from '@/lib/queries';

export function ArticleView({ articleId }: { articleId: string }) {
  const membership = useMembership();
  const orgId = membership.organization.id;
  const staff = isStaff(membership.role);
  const router = useRouter();
  const article = useArticle(orgId, articleId);
  const remove = useDeleteArticle(orgId);

  const backLink = (
    <Button asChild variant="ghost" size="sm" className="-ml-2 w-fit">
      <Link href={`/orgs/${orgId}/kb`}>
        <ArrowLeft /> Back to knowledge base
      </Link>
    </Button>
  );

  if (article.isPending) {
    return (
      <div className="space-y-4" aria-busy="true">
        {backLink}
        <Skeleton className="h-9 w-2/3" />
        <Skeleton className="h-80" />
      </div>
    );
  }
  if (article.isError) {
    const notFound = article.error instanceof ApiError && article.error.status === 404;
    return (
      <>
        {backLink}
        <Card>
          {notFound ? (
            <EmptyState icon={SearchX} title="Article not found" description="It does not exist or is not published." />
          ) : (
            <ErrorState error={article.error} onRetry={() => article.refetch()} />
          )}
        </Card>
      </>
    );
  }

  const a = article.data;
  const onDelete = () =>
    remove.mutate(a.id, {
      onSuccess: () => {
        toast.success('Article deleted');
        router.push(`/orgs/${orgId}/kb`);
      },
      onError: (error) => toast.error(error.message),
    });

  return (
    <>
      <div className="space-y-2">
        {backLink}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-2">
            {staff && <Badge variant={a.status === 'PUBLISHED' ? 'default' : 'secondary'}>{ARTICLE_STATUS_LABELS[a.status]}</Badge>}
            <h1 className="text-2xl font-semibold tracking-tight break-words">{a.title}</h1>
          </div>
          {staff && (
            <div className="flex gap-2">
              <ArticleFormDialog
                orgId={orgId}
                article={a}
                trigger={
                  <Button variant="outline">
                    <Pencil /> Edit
                  </Button>
                }
              />
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button variant="outline" disabled={remove.isPending}>
                    <Trash2 /> Delete
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Delete this article?</AlertDialogTitle>
                    <AlertDialogDescription>This cannot be undone.</AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction variant="destructive" onClick={onDelete}>
                      Delete
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>
          )}
        </div>
      </div>
      <Card>
        <CardHeader>
          <CardDescription>
            {a.authorName} · updated {formatDateTime(a.updatedAt)}
          </CardDescription>
          {a.tags.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {a.tags.map((t) => (
                <Badge key={t} variant="outline">
                  {t}
                </Badge>
              ))}
            </div>
          )}
        </CardHeader>
        <CardContent>
          {/* Rendered as plain text: article content is never interpreted as HTML. */}
          <div className="text-sm leading-relaxed whitespace-pre-wrap break-words">{a.body}</div>
        </CardContent>
      </Card>
    </>
  );
}

'use client';

import { BookOpen, Plus, Search } from 'lucide-react';
import Link from 'next/link';
import { useDeferredValue, useState } from 'react';
import { isStaff, type ArticleStatus } from '@supportdesk/shared';
import { ARTICLE_STATUS_LABELS, ArticleFormDialog } from '@/components/article-form-dialog';
import { EmptyState, ErrorState, PageHeader } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { formatRelative } from '@/lib/format';
import { useMembership } from '@/lib/org-context';
import { useArticles } from '@/lib/queries';

type StatusFilter = ArticleStatus | 'ALL';

export function KbView() {
  const membership = useMembership();
  const orgId = membership.organization.id;
  const staff = isStaff(membership.role);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<StatusFilter>(staff ? 'ALL' : 'PUBLISHED');
  // Deferred so typing does not fire a request per keystroke while rendering stays responsive.
  const q = useDeferredValue(search.trim());
  const articles = useArticles(orgId, q, status);

  return (
    <>
      <PageHeader
        title="Knowledge base"
        description={staff ? 'Help articles for your customers and team.' : 'Answers to common questions.'}
        actions={
          staff && (
            <ArticleFormDialog
              orgId={orgId}
              trigger={
                <Button>
                  <Plus /> New article
                </Button>
              }
            />
          )
        }
      />
      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            placeholder="Search articles…"
            aria-label="Search articles"
            className="pl-8"
            maxLength={200}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        {staff && (
          <Select value={status} onValueChange={(v) => setStatus(v as StatusFilter)}>
            <SelectTrigger aria-label="Status" className="sm:w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All statuses</SelectItem>
              <SelectItem value="PUBLISHED">Published</SelectItem>
              <SelectItem value="DRAFT">Drafts</SelectItem>
            </SelectContent>
          </Select>
        )}
      </div>

      {articles.isPending ? (
        <div className="grid gap-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
      ) : articles.isError ? (
        <Card>
          <ErrorState error={articles.error} onRetry={() => articles.refetch()} />
        </Card>
      ) : articles.data.length === 0 ? (
        <Card>
          <EmptyState
            icon={BookOpen}
            title={q ? 'No matching articles' : 'No articles yet'}
            description={q ? 'Try different keywords.' : staff ? 'Create the first article for your customers.' : undefined}
          />
        </Card>
      ) : (
        <ul className="grid gap-3" aria-label="Articles">
          {articles.data.map((a) => (
            <li key={a.id}>
              <Link href={`/orgs/${orgId}/kb/${a.id}`} className="block rounded-xl focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                <Card className="transition-colors hover:bg-muted/40">
                  <CardHeader>
                    <div className="flex flex-wrap items-center gap-2">
                      <CardTitle className="break-words">{a.title}</CardTitle>
                      {staff && a.status === 'DRAFT' && <Badge variant="secondary">{ARTICLE_STATUS_LABELS.DRAFT}</Badge>}
                    </div>
                    <CardDescription>
                      {a.authorName} · updated <span suppressHydrationWarning>{formatRelative(a.updatedAt)}</span>
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    <p className="line-clamp-2 text-sm text-muted-foreground">{a.excerpt}</p>
                    {a.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {a.tags.map((t) => (
                          <Badge key={t} variant="outline">
                            {t}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

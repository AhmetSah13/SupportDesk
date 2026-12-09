'use client';

import { Download, Loader2, Paperclip, Trash2, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { ATTACHMENT_TYPES, isManager, MAX_ATTACHMENT_BYTES, type AttachmentDto } from '@supportdesk/shared';
import { ErrorState } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { formatRelative } from '@/lib/format';
import { useMembership } from '@/lib/org-context';
import { downloadAttachment, useAttachments, useDeleteAttachment, useUploadAttachment } from '@/lib/queries';

const ACCEPT = Object.keys(ATTACHMENT_TYPES)
  .map((ext) => `.${ext}`)
  .join(',');
const MAX_MB = MAX_ATTACHMENT_BYTES / (1024 * 1024);

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Mirrors the API checks for fast feedback; the API remains authoritative. */
function clientValidationError(file: File): string | null {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (!ATTACHMENT_TYPES[ext]) return 'This file type is not allowed';
  if (file.size === 0) return 'File is empty';
  if (file.size > MAX_ATTACHMENT_BYTES) return `Files can be at most ${MAX_MB} MB`;
  return null;
}

export function TicketAttachments({ ticketId }: { ticketId: string }) {
  const membership = useMembership();
  const orgId = membership.organization.id;
  const attachments = useAttachments(orgId, ticketId);
  const upload = useUploadAttachment(orgId, ticketId);
  const remove = useDeleteAttachment(orgId, ticketId);
  const inputRef = useRef<HTMLInputElement>(null);
  const [downloading, setDownloading] = useState<string | null>(null);

  const onFile = (file: File | undefined) => {
    if (inputRef.current) inputRef.current.value = '';
    if (!file) return;
    const error = clientValidationError(file);
    if (error) return void toast.error(error);
    upload.mutate(file, {
      onSuccess: () => toast.success(`${file.name} uploaded`),
      onError: (err) => toast.error(err.message),
    });
  };

  const onDownload = async (attachment: AttachmentDto) => {
    setDownloading(attachment.id);
    try {
      await downloadAttachment(orgId, ticketId, attachment);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Download failed');
    } finally {
      setDownloading(null);
    }
  };

  const canDelete = (a: AttachmentDto) => a.uploader.id === membership.id || isManager(membership.role);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Attachments</CardTitle>
        <CardDescription>
          Images, PDF or text files up to {MAX_MB} MB. Only people with access to this ticket can download them.
        </CardDescription>
        <CardAction>
          <input ref={inputRef} type="file" accept={ACCEPT} className="sr-only" aria-label="Attach file" onChange={(e) => onFile(e.target.files?.[0])} />
          <Button variant="outline" size="sm" disabled={upload.isPending} onClick={() => inputRef.current?.click()}>
            {upload.isPending ? <Loader2 className="animate-spin" /> : <Upload />}
            Upload
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent>
        {attachments.isPending ? (
          <Skeleton className="h-10" />
        ) : attachments.isError ? (
          <ErrorState error={attachments.error} onRetry={() => attachments.refetch()} className="py-4" />
        ) : attachments.data.length === 0 ? (
          <p className="text-sm text-muted-foreground">No attachments.</p>
        ) : (
          <ul className="divide-y" aria-label="Attachments">
            {attachments.data.map((a) => (
              <li key={a.id} className="flex items-center gap-3 py-2">
                <Paperclip className="size-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium" title={a.fileName}>
                    {a.fileName}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {formatSize(a.size)} · {a.uploader.user.name} ·{' '}
                    <span suppressHydrationWarning>{formatRelative(a.createdAt)}</span>
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Download ${a.fileName}`}
                  disabled={downloading === a.id}
                  onClick={() => onDownload(a)}
                >
                  {downloading === a.id ? <Loader2 className="animate-spin" /> : <Download />}
                </Button>
                {canDelete(a) && (
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Delete ${a.fileName}`}
                    disabled={remove.isPending}
                    onClick={() =>
                      remove.mutate(a.id, {
                        onSuccess: () => toast.success(`${a.fileName} deleted`),
                        onError: (err) => toast.error(err.message),
                      })
                    }
                  >
                    <Trash2 />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

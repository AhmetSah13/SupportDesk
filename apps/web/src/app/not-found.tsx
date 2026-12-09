import Link from 'next/link';
import { Button } from '@/components/ui/button';

export default function NotFound() {
  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-3 p-6 text-center">
      <p className="text-sm font-medium text-muted-foreground">404</p>
      <h1 className="text-2xl font-semibold tracking-tight">Page not found</h1>
      <p className="max-w-sm text-sm text-muted-foreground">
        The page does not exist, or it belongs to an organization you are not a member of.
      </p>
      <Button asChild variant="outline" className="mt-2">
        <Link href="/orgs">Go to organizations</Link>
      </Button>
    </main>
  );
}

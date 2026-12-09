'use client';

import { ErrorState } from '@/components/states';

export default function OrgError({ error, reset }: { error: Error; reset: () => void }) {
  return <ErrorState error={error} onRetry={reset} />;
}

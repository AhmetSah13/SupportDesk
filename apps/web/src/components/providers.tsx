'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from 'next-themes';
import { useEffect, useState } from 'react';
import type { UserDto } from '@supportdesk/shared';
import { Toaster } from '@/components/ui/sonner';
import { ApiError } from '@/lib/api';
import { AuthProvider } from '@/lib/auth-context';
import { useUiStore } from '@/lib/ui-store';

const STALE_TIME_MS = 30_000;
const MAX_RETRIES = 2;

function makeQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        // Server-prefetched data is fresh on hydration; avoid an immediate refetch.
        staleTime: STALE_TIME_MS,
        // Client errors (403/404/validation) will not succeed on retry.
        retry: (count, error) => !(error instanceof ApiError && error.status < 500) && count < MAX_RETRIES,
      },
    },
  });
}

export function Providers({ children, initialUser }: { children: React.ReactNode; initialUser: UserDto | null }) {
  // One client per browser session (and per request on the server).
  const [queryClient] = useState(makeQueryClient);

  useEffect(() => {
    void useUiStore.persist.rehydrate();
  }, []);

  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      <QueryClientProvider client={queryClient}>
        <AuthProvider initialUser={initialUser}>{children}</AuthProvider>
        <Toaster richColors closeButton />
      </QueryClientProvider>
    </ThemeProvider>
  );
}

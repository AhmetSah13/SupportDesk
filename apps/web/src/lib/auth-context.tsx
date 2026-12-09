'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { AuthResponse, UserDto } from '@supportdesk/shared';
import { api, refreshSession, setAccessToken } from './api';

type Status = 'loading' | 'authenticated' | 'anonymous';

interface AuthContextValue {
  user: UserDto | null;
  status: Status;
  login(email: string, password: string): Promise<void>;
  register(name: string, email: string, password: string): Promise<void>;
  logout(): Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/**
 * `initialUser` comes from the server render (validated access cookie), so
 * authenticated pages render immediately; the browser still restores its
 * in-memory access token from the refresh cookie on mount.
 */
export function AuthProvider({ children, initialUser }: { children: React.ReactNode; initialUser: UserDto | null }) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const [user, setUser] = useState<UserDto | null>(initialUser);
  const [status, setStatus] = useState<Status>(initialUser ? 'authenticated' : 'loading');
  const userIdRef = useRef<string | null>(initialUser?.id ?? null);

  const applySession = useCallback(
    (session: AuthResponse | null) => {
      setAccessToken(session?.accessToken ?? null);
      const nextUserId = session?.user.id ?? null;
      // Never let one account's cached server data survive into another's session.
      // The same applies to the router's cache of server-rendered (cookie-dependent) payloads.
      if (userIdRef.current !== nextUserId) {
        queryClient.clear();
        router.refresh();
      }
      userIdRef.current = nextUserId;
      setUser(session?.user ?? null);
      setStatus(session ? 'authenticated' : 'anonymous');
    },
    [queryClient, router],
  );

  useEffect(() => {
    refreshSession()
      .then(applySession)
      .catch(() => applySession(null));
  }, [applySession]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      status,
      login: async (email, password) =>
        applySession(await api<AuthResponse>('POST', '/auth/login', { email, password })),
      register: async (name, email, password) =>
        applySession(await api<AuthResponse>('POST', '/auth/register', { name, email, password })),
      logout: async () => {
        await api('POST', '/auth/logout').catch(() => undefined);
        applySession(null);
      },
    }),
    [user, status, applySession],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

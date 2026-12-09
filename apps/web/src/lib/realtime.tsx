'use client';

import { useQueryClient } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { toast } from 'sonner';
import {
  REALTIME_EVENTS,
  REALTIME_NAMESPACE,
  type MessageDto,
  type NotificationEvent,
  type TicketMessageEvent,
} from '@supportdesk/shared';
import { getAccessToken, refreshSession } from './api';
import { queryKeys } from './query-keys';

/**
 * Socket.IO connects straight to the API: Next.js rewrites do not proxy
 * WebSocket upgrades. Auth uses the in-memory access token (no cookies), so
 * cross-site WebSocket hijacking does not apply.
 */
const REALTIME_URL = `${process.env.NEXT_PUBLIC_REALTIME_URL ?? 'http://localhost:4100'}${REALTIME_NAMESPACE}`;

const NOTIFICATION_TEXT: Record<NotificationEvent['kind'], string> = {
  ticket_created: 'New ticket',
  ticket_message: 'New reply',
  sla_breached: 'SLA deadline passed',
};

const SocketContext = createContext<Socket | null>(null);

/**
 * One socket per active organization (the provider is remounted on org
 * switch). The server re-checks every permission; this only manages the
 * connection lifecycle: token refresh on expiry and re-subscription.
 */
export function RealtimeProvider({ orgId, children }: { orgId: string; children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const [socket, setSocket] = useState<Socket | null>(null);

  useEffect(() => {
    const s = io(REALTIME_URL, {
      transports: ['websocket'],
      // Called on every (re)connect, so a refreshed token is always used.
      auth: (cb) => {
        const token = getAccessToken();
        if (token) cb({ token });
        else void refreshSession().then((session) => cb({ token: session?.accessToken ?? '' }));
      },
    });
    let refreshedAfterError = false;

    const subscribeOrg = () => s.emit(REALTIME_EVENTS.subscribeOrg, { orgId });
    s.on('connect', () => {
      refreshedAfterError = false;
      subscribeOrg();
    });
    // Server-initiated disconnects are not retried automatically: refresh, then reconnect.
    s.on(REALTIME_EVENTS.sessionExpired, async () => {
      if (await refreshSession()) s.connect();
    });
    s.on('connect_error', async (error) => {
      if (error.message !== 'unauthorized' || refreshedAfterError) return;
      refreshedAfterError = true;
      if (await refreshSession()) s.connect();
    });
    s.on(REALTIME_EVENTS.accessChanged, () => {
      // Permissions changed: refresh memberships and let the server decide again.
      void queryClient.invalidateQueries({ queryKey: queryKeys.memberships });
      subscribeOrg();
    });
    s.on(REALTIME_EVENTS.notification, (event: NotificationEvent) => {
      if (event.organizationId !== orgId) return;
      toast.info(`${NOTIFICATION_TEXT[event.kind]} · #${event.ticketNumber}`, { description: event.title });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.org(orgId),
        predicate: (q) => q.queryKey[2] === 'tickets' || q.queryKey[2] === 'dashboard',
      });
    });

    setSocket(s);
    return () => {
      s.disconnect();
      setSocket(null);
    };
  }, [orgId, queryClient]);

  return <SocketContext.Provider value={socket}>{children}</SocketContext.Provider>;
}

/** Live messages for one ticket: subscribes (re-subscribing after reconnects) and appends to the cache. */
export function useTicketRealtime(orgId: string, ticketId: string): void {
  const socket = useContext(SocketContext);
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!socket) return;
    const target = { orgId, ticketId };
    const subscribe = () => socket.emit(REALTIME_EVENTS.subscribeTicket, target);
    const onMessage = (event: TicketMessageEvent) => {
      if (event.organizationId !== orgId || event.ticketId !== ticketId) return;
      queryClient.setQueryData<MessageDto[]>(queryKeys.messages(orgId, ticketId), (old) =>
        old?.some((m) => m.id === event.message.id) ? old : [...(old ?? []), event.message],
      );
    };
    if (socket.connected) subscribe();
    socket.on('connect', subscribe);
    socket.on(REALTIME_EVENTS.accessChanged, subscribe);
    socket.on(REALTIME_EVENTS.ticketMessage, onMessage);
    return () => {
      socket.emit(REALTIME_EVENTS.unsubscribeTicket, target);
      socket.off('connect', subscribe);
      socket.off(REALTIME_EVENTS.accessChanged, subscribe);
      socket.off(REALTIME_EVENTS.ticketMessage, onMessage);
    };
  }, [socket, orgId, ticketId, queryClient]);
}

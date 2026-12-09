import { Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { SkipThrottle } from '@nestjs/throttler';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import {
  REALTIME_EVENTS,
  REALTIME_NAMESPACE,
  type MessageDto,
  type NotificationEvent,
  type SubscribeAck,
  type TicketMessageEvent,
} from '@supportdesk/shared';
import { isUUID } from 'class-validator';
import type { Namespace, Socket } from 'socket.io';
import type { AccessTokenPayload } from '../auth/auth.service';
import { Public } from '../auth/guards';
import { Role } from '../generated/prisma/enums';
import type { MembershipContext } from '../organizations/membership.guard';
import { PrismaService } from '../prisma/prisma.service';
import { visibleTicketsWhere } from '../tickets/ticket-visibility';

interface SocketData {
  userId: string;
  expiresAt: number; // ms epoch of the access token expiry
  expiryTimer?: NodeJS.Timeout;
}
type AppSocket = Socket & { data: SocketData };

/** Room names. Every tenant-scoped room starts with the organization id. */
const rooms = {
  org: (orgId: string) => `org:${orgId}:`,
  ticket: (orgId: string, ticketId: string) => `org:${orgId}:ticket:${ticketId}`,
  staff: (orgId: string) => `org:${orgId}:staff`,
  member: (orgId: string, userId: string) => `org:${orgId}:user:${userId}`,
};

const STAFF_ROLES: Role[] = [Role.OWNER, Role.ADMIN, Role.AGENT];
const deny = (error = 'not_found'): SubscribeAck => ({ ok: false, error });

/**
 * Socket.IO gateway for live ticket messages and notifications.
 *
 * - Authentication: the access JWT is verified in a handshake middleware; the
 *   socket is disconnected (with `session:expired`) when the token expires, so
 *   the client must refresh and reconnect.
 * - Authorization: subscriptions re-check membership and ticket visibility in
 *   the database, and every emit re-checks the current membership of each
 *   recipient socket, so revoked access stops delivery immediately.
 * - Clients only send subscriptions; all writes go through the REST API.
 * Single-node: rooms live in this process (no Redis adapter yet).
 */
// The global HTTP guards do not fit socket events: authentication happens once in
// the handshake middleware below and every handler re-checks authorization itself.
@Public()
@SkipThrottle()
@WebSocketGateway({ namespace: REALTIME_NAMESPACE, transports: ['websocket'] })
export class RealtimeGateway implements OnGatewayInit, OnGatewayDisconnect {
  private readonly logger = new Logger(RealtimeGateway.name);
  @WebSocketServer() private server!: Namespace;

  constructor(
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  afterInit(namespace: Namespace): void {
    namespace.use((socket: AppSocket, next) => {
      const token: unknown = socket.handshake.auth?.token;
      if (typeof token !== 'string' || token === '') return next(new Error('unauthorized'));
      try {
        const payload = this.jwt.verify<AccessTokenPayload & { exp: number }>(token, { algorithms: ['HS256'] });
        socket.data.userId = payload.sub;
        socket.data.expiresAt = payload.exp * 1000;
        socket.data.expiryTimer = setTimeout(() => {
          socket.emit(REALTIME_EVENTS.sessionExpired);
          socket.disconnect(true);
        }, socket.data.expiresAt - Date.now());
        next();
      } catch {
        next(new Error('unauthorized'));
      }
    });
  }

  handleDisconnect(socket: AppSocket): void {
    clearTimeout(socket.data.expiryTimer);
  }

  /** Selects the organization the client is viewing; leaves every room of other organizations. */
  @SubscribeMessage(REALTIME_EVENTS.subscribeOrg)
  async subscribeOrg(@ConnectedSocket() socket: AppSocket, @MessageBody() body: unknown): Promise<SubscribeAck> {
    const orgId = (body as { orgId?: unknown } | null)?.orgId;
    if (typeof orgId !== 'string' || !isUUID(orgId)) return deny('bad_request');
    const membership = await this.membershipOf(socket.data.userId, orgId);
    if (!membership) return deny();

    this.leaveRooms(socket, (room) => room.startsWith('org:') && !room.startsWith(rooms.org(orgId)));
    await socket.join(rooms.member(orgId, socket.data.userId));
    if (STAFF_ROLES.includes(membership.role)) await socket.join(rooms.staff(orgId));
    else await socket.leave(rooms.staff(orgId));
    return { ok: true };
  }

  @SubscribeMessage(REALTIME_EVENTS.subscribeTicket)
  async subscribeTicket(@ConnectedSocket() socket: AppSocket, @MessageBody() body: unknown): Promise<SubscribeAck> {
    const { orgId, ticketId } = (body ?? {}) as { orgId?: unknown; ticketId?: unknown };
    if (typeof orgId !== 'string' || typeof ticketId !== 'string' || !isUUID(orgId) || !isUUID(ticketId)) {
      return deny('bad_request');
    }
    const membership = await this.membershipOf(socket.data.userId, orgId);
    if (!membership) return deny();
    const ticket = await this.prisma.ticket.findFirst({
      where: { ...visibleTicketsWhere(membership), id: ticketId },
      select: { id: true },
    });
    if (!ticket) return deny();
    await socket.join(rooms.ticket(orgId, ticketId));
    return { ok: true };
  }

  @SubscribeMessage(REALTIME_EVENTS.unsubscribeTicket)
  async unsubscribeTicket(@ConnectedSocket() socket: AppSocket, @MessageBody() body: unknown): Promise<SubscribeAck> {
    const { orgId, ticketId } = (body ?? {}) as { orgId?: unknown; ticketId?: unknown };
    if (typeof orgId !== 'string' || typeof ticketId !== 'string') return deny('bad_request');
    await socket.leave(rooms.ticket(orgId, ticketId));
    return { ok: true };
  }

  // ---- Server-side emitters (called by services after a successful write) ----

  /** New message on a ticket: delivered to subscribers that may still see the ticket. */
  async emitTicketMessage(
    ticket: { id: string; organizationId: string; requesterMembershipId: string },
    message: MessageDto,
  ): Promise<void> {
    const event: TicketMessageEvent = { organizationId: ticket.organizationId, ticketId: ticket.id, message };
    await this.emitVerified(
      rooms.ticket(ticket.organizationId, ticket.id),
      ticket.organizationId,
      (m) => m.role !== Role.CUSTOMER || m.id === ticket.requesterMembershipId,
      REALTIME_EVENTS.ticketMessage,
      event,
    );
  }

  /** Notification for all staff currently viewing the organization. */
  async notifyStaff(event: NotificationEvent): Promise<void> {
    await this.emitVerified(
      rooms.staff(event.organizationId),
      event.organizationId,
      (m) => STAFF_ROLES.includes(m.role),
      REALTIME_EVENTS.notification,
      event,
    );
  }

  /** Notification for specific users of the organization (by user id). */
  async notifyUsers(userIds: string[], event: NotificationEvent): Promise<void> {
    await Promise.all(
      [...new Set(userIds)].map((userId) =>
        this.emitVerified(rooms.member(event.organizationId, userId), event.organizationId, () => true, REALTIME_EVENTS.notification, event),
      ),
    );
  }

  /**
   * Emits to the sockets of a room after re-checking, in one query, that each
   * socket's user is still a member of the organization and passes `allowed`.
   * Sockets that lost access, or whose token expired, are removed from the room.
   */
  private async emitVerified(
    room: string,
    orgId: string,
    allowed: (membership: MembershipContext) => boolean,
    event: string,
    payload: unknown,
  ): Promise<void> {
    try {
      const sockets = await this.server.in(room).fetchSockets();
      if (sockets.length === 0) return;
      const userIds = [...new Set(sockets.map((s) => (s.data as SocketData).userId))];
      const memberships = await this.prisma.membership.findMany({
        where: { organizationId: orgId, userId: { in: userIds } },
        select: { id: true, organizationId: true, userId: true, role: true },
      });
      const byUser = new Map(memberships.map((m) => [m.userId, m]));
      const now = Date.now();
      for (const socket of sockets) {
        const data = socket.data as SocketData;
        const membership = byUser.get(data.userId);
        if (data.expiresAt <= now) {
          socket.emit(REALTIME_EVENTS.sessionExpired);
          socket.disconnect(true);
        } else if (!membership || !allowed(membership)) {
          this.leaveRooms(socket, (r) => r.startsWith(rooms.org(orgId)));
          socket.emit(REALTIME_EVENTS.accessChanged, { organizationId: orgId });
        } else {
          socket.emit(event, payload);
        }
      }
    } catch (error) {
      // Realtime delivery is best effort; the REST write already succeeded.
      this.logger.warn(`Realtime emit to ${room} failed: ${(error as Error).message}`);
    }
  }

  private leaveRooms(socket: { rooms: Set<string>; leave(room: string): unknown }, predicate: (room: string) => boolean) {
    for (const room of [...socket.rooms]) if (predicate(room)) void socket.leave(room);
  }

  private membershipOf(userId: string, orgId: string): Promise<MembershipContext | null> {
    return this.prisma.membership.findUnique({
      where: { userId_organizationId: { userId, organizationId: orgId } },
      select: { id: true, organizationId: true, userId: true, role: true },
    });
  }
}

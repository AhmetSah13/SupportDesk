/**
 * API integration tests: the real AppModule and HTTP pipeline, exercised with
 * Supertest (REST) and socket.io-client (WebSocket). Needs the docker-compose
 * services and a migrated database; every run creates its own uniquely named
 * synthetic users and organizations, so it does not depend on or modify seed data.
 */
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { REALTIME_EVENTS, REALTIME_NAMESPACE, type AuthResponse, type SubscribeAck } from '@supportdesk/shared';
import { io, type Socket } from 'socket.io-client';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';

const PASSWORD = 'Integration-Pass-1';
const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);

interface Actor {
  token: string;
  refreshCookie: string;
  userId: string;
  email: string;
}

let app: NestExpressApplication;
let baseUrl: string;
const actors = {} as Record<'ownerA' | 'customer1' | 'customer2' | 'ownerB', Actor>;
let orgA: string;
let orgB: string;
let ticketA: string;

const api = () => request(app.getHttpServer());
const auth = (actor: Actor) => ({ Authorization: `Bearer ${actor.token}` });

function refreshCookieOf(res: request.Response): string {
  const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
  const cookie = cookies.find((c) => c.startsWith('sd_refresh='));
  if (!cookie) throw new Error('No refresh cookie set');
  return cookie.split(';')[0];
}

async function register(key: string): Promise<Actor> {
  const email = `${key.toLowerCase()}-${RUN}@int.test`;
  const res = await api().post('/api/auth/register').send({ email, name: `Int ${key}`, password: PASSWORD }).expect(201);
  const body = res.body as AuthResponse;
  return { token: body.accessToken, refreshCookie: refreshCookieOf(res), userId: body.user.id, email };
}

async function createOrg(owner: Actor, name: string): Promise<string> {
  const res = await api().post('/api/organizations').set(auth(owner)).send({ name }).expect(201);
  return res.body.organization.id as string;
}

function connect(token?: string): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = io(`${baseUrl}${REALTIME_NAMESPACE}`, {
      transports: ['websocket'],
      auth: token ? { token } : {},
      reconnection: false,
      forceNew: true,
    });
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', (error) => {
      socket.close();
      reject(error);
    });
  });
}
const ack = (socket: Socket, event: string, data: unknown): Promise<SubscribeAck> =>
  socket.timeout(3000).emitWithAck(event, data);

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = moduleRef.createNestApplication<NestExpressApplication>({ logger: ['error'] });
  configureApp(app);
  await app.listen(0, '127.0.0.1');
  baseUrl = await app.getUrl();

  for (const key of ['ownerA', 'customer1', 'customer2', 'ownerB'] as const) actors[key] = await register(key);
  orgA = await createOrg(actors.ownerA, `Int Org A ${RUN}`);
  orgB = await createOrg(actors.ownerB, `Int Org B ${RUN}`);
  for (const key of ['customer1', 'customer2'] as const) {
    await api()
      .post(`/api/organizations/${orgA}/members`)
      .set(auth(actors.ownerA))
      .send({ email: actors[key].email, role: 'CUSTOMER' })
      .expect(201);
  }
  const ticket = await api()
    .post(`/api/organizations/${orgA}/tickets`)
    .set(auth(actors.customer1))
    .send({ title: 'Cannot log in', description: 'Synthetic integration ticket', priority: 'HIGH' })
    .expect(201);
  ticketA = ticket.body.id;
});

afterAll(async () => {
  await app?.close();
});

describe('authentication', () => {
  it('rejects missing, forged and wrong credentials; rotates refresh tokens and detects reuse', async () => {
    await api().get('/api/auth/me').expect(401);
    await api().get('/api/auth/me').set('Authorization', 'Bearer not-a-jwt').expect(401);
    const me = await api().get('/api/auth/me').set(auth(actors.ownerA)).expect(200);
    expect(me.body.email).toBe(actors.ownerA.email);
    await api().post('/api/auth/login').send({ email: actors.ownerA.email, password: 'wrong-password' }).expect(401);

    const original = actors.ownerB.refreshCookie;
    const rotated = await api().post('/api/auth/refresh').set('Cookie', original).expect(200);
    expect(refreshCookieOf(rotated)).not.toBe(original);
    // Replaying the already-used refresh token is rejected and revokes the session family.
    await api().post('/api/auth/refresh').set('Cookie', original).expect(401);
    await api().post('/api/auth/refresh').set('Cookie', refreshCookieOf(rotated)).expect(401);
  });
});

describe('tenant isolation', () => {
  it("hides another organization's tickets from its outsiders (404), whichever org id is used", async () => {
    const outsider = auth(actors.ownerB);
    await api().get(`/api/organizations/${orgA}/tickets`).set(outsider).expect(404);
    await api().get(`/api/organizations/${orgA}/tickets/${ticketA}`).set(outsider).expect(404);
    await api().get(`/api/organizations/${orgB}/tickets/${ticketA}`).set(outsider).expect(404);
    await api().patch(`/api/organizations/${orgB}/tickets/${ticketA}`).set(outsider).send({ status: 'CLOSED' }).expect(404);
    await api().post(`/api/organizations/${orgB}/tickets/${ticketA}/messages`).set(outsider).send({ body: 'x' }).expect(404);
    const own = await api().get(`/api/organizations/${orgB}/tickets`).set(outsider).expect(200);
    expect(own.body.total).toBe(0);
  });

  it('lets customers see only their own tickets while staff see all tickets of the organization', async () => {
    const other = await api().get(`/api/organizations/${orgA}/tickets`).set(auth(actors.customer2)).expect(200);
    expect(other.body.items).toEqual([]);
    await api().get(`/api/organizations/${orgA}/tickets/${ticketA}`).set(auth(actors.customer2)).expect(404);
    await api().get(`/api/organizations/${orgA}/tickets/${ticketA}/messages`).set(auth(actors.customer2)).expect(404);
    // Customers cannot manage members.
    await api().get(`/api/organizations/${orgA}/members`).set(auth(actors.customer2)).expect(403);

    const staff = await api().get(`/api/organizations/${orgA}/tickets`).set(auth(actors.ownerA)).expect(200);
    expect(staff.body.items.map((t: { id: string }) => t.id)).toEqual([ticketA]);
  });
});

describe('attachments', () => {
  it('stores validated files and only lets members who can see the ticket list, download or delete them', async () => {
    const base = `/api/organizations/${orgA}/tickets/${ticketA}/attachments`;
    await api()
      .post(base)
      .set(auth(actors.customer1))
      .attach('file', Buffer.from('MZ fake executable'), { filename: 'photo.png', contentType: 'image/png' })
      .expect(400);
    const upload = await api()
      .post(base)
      .set(auth(actors.customer1))
      .attach('file', PNG, { filename: 'screenshot.png', contentType: 'image/png' })
      .expect(201);
    const attachmentId: string = upload.body.id;

    for (const [actor, org] of [
      [actors.customer2, orgA],
      [actors.ownerB, orgA],
      [actors.ownerB, orgB],
    ] as const) {
      const path = `/api/organizations/${org}/tickets/${ticketA}/attachments`;
      await api().get(path).set(auth(actor)).expect(404);
      await api().get(`${path}/${attachmentId}/download`).set(auth(actor)).expect(404);
      await api().delete(`${path}/${attachmentId}`).set(auth(actor)).expect(404);
    }

    const download = await api()
      .get(`${base}/${attachmentId}/download`)
      .set(auth(actors.ownerA))
      .buffer(true)
      .parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => done(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect(Buffer.compare(download.body as Buffer, PNG)).toBe(0);
    expect(download.headers['content-disposition']).toMatch(/^attachment;/);
    expect(download.headers['x-content-type-options']).toBe('nosniff');

    await api().delete(`${base}/${attachmentId}`).set(auth(actors.customer1)).expect(204);
    await api().get(`${base}/${attachmentId}/download`).set(auth(actors.ownerA)).expect(404);
  });
});

describe('WebSocket permissions', () => {
  it('authenticates the handshake and delivers ticket messages only to permitted subscribers', async () => {
    await expect(connect()).rejects.toThrow('unauthorized');
    await expect(connect('forged.jwt.token')).rejects.toThrow('unauthorized');

    const [requester, otherCustomer, outsider] = await Promise.all([
      connect(actors.customer1.token),
      connect(actors.customer2.token),
      connect(actors.ownerB.token),
    ]);
    try {
      expect(await ack(outsider, REALTIME_EVENTS.subscribeOrg, { orgId: orgA })).toEqual({ ok: false, error: 'not_found' });
      expect(await ack(outsider, REALTIME_EVENTS.subscribeTicket, { orgId: orgB, ticketId: ticketA })).toMatchObject({ ok: false });
      expect(await ack(otherCustomer, REALTIME_EVENTS.subscribeOrg, { orgId: orgA })).toEqual({ ok: true });
      expect(await ack(otherCustomer, REALTIME_EVENTS.subscribeTicket, { orgId: orgA, ticketId: ticketA })).toMatchObject({ ok: false });
      expect(await ack(requester, REALTIME_EVENTS.subscribeTicket, { orgId: orgA, ticketId: ticketA })).toEqual({ ok: true });

      const received: Record<string, unknown[]> = { requester: [], otherCustomer: [], outsider: [] };
      requester.on(REALTIME_EVENTS.ticketMessage, (m) => received.requester.push(m));
      otherCustomer.on(REALTIME_EVENTS.ticketMessage, (m) => received.otherCustomer.push(m));
      outsider.on(REALTIME_EVENTS.ticketMessage, (m) => received.outsider.push(m));

      await api()
        .post(`/api/organizations/${orgA}/tickets/${ticketA}/messages`)
        .set(auth(actors.ownerA))
        .send({ body: 'We are looking into it.' })
        .expect(201);
      await new Promise((resolve) => setTimeout(resolve, 500));

      expect(received.requester).toHaveLength(1);
      expect(received.otherCustomer).toHaveLength(0);
      expect(received.outsider).toHaveLength(0);
    } finally {
      for (const socket of [requester, otherCustomer, outsider]) socket.close();
    }
  });
});

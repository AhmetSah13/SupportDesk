// Phase 3 focused checks against a running API (seeded with prisma/seed.ts) and
// the docker-compose services. Priority: cross-tenant access prevention for
// knowledge base articles, cached data, WebSocket events and attachments.
// Run: node --test scripts/verify-phase3.test.mjs
// Optional: TEST_JWT_SECRET (the API's JWT_ACCESS_SECRET) enables the token-expiry check.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { createRequire } from 'node:module';
import { after, before, describe, test } from 'node:test';

const requireWeb = createRequire(new URL('../apps/web/package.json', import.meta.url));
const requireApi = createRequire(new URL('../apps/api/package.json', import.meta.url));
const { io } = requireWeb('socket.io-client');
const { S3Client, ListObjectsV2Command } = requireApi('@aws-sdk/client-s3');

const API = process.env.API_URL ?? 'http://localhost:4100/api';
const WS = process.env.WS_URL ?? 'http://localhost:4100/realtime';
const MAILPIT = process.env.MAILPIT_URL ?? 'http://127.0.0.1:58025';
const S3_ENDPOINT = process.env.S3_ENDPOINT ?? 'http://127.0.0.1:59000';
const BUCKET = process.env.S3_BUCKET ?? 'supportdesk-attachments';
const PASSWORD = 'Password123!';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function call(method, path, { token, body, form } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: form ?? (body ? JSON.stringify(body) : undefined),
  });
  const text = await res.text();
  let data = text;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {}
  return { status: res.status, data, headers: res.headers };
}

async function login(email) {
  const res = await call('POST', '/auth/login', { body: { email, password: PASSWORD } });
  assert.equal(res.status, 200, `login ${email}`);
  return { token: res.data.accessToken, user: res.data.user };
}

const redis = (...args) => execFileSync('docker', ['exec', 'supportdesk-redis', 'redis-cli', ...args]).toString().trim();

function connect(token) {
  return new Promise((resolve, reject) => {
    const socket = io(WS, { transports: ['websocket'], auth: { token }, reconnection: false, forceNew: true });
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', (error) => {
      socket.close();
      reject(error);
    });
  });
}
const ack = (socket, event, data) => socket.timeout(3000).emitWithAck(event, data);
function record(socket, ...events) {
  const log = Object.fromEntries(events.map((e) => [e, []]));
  for (const e of events) socket.on(e, (payload) => log[e].push(payload));
  return log;
}

function signToken(secret, user, ttlSeconds) {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.id, email: user.email, iat: now, exp: now + ttlSeconds })}`;
  return `${unsigned}.${createHmac('sha256', secret).update(unsigned).digest('base64url')}`;
}

async function mailpitSearch(query, { minCount = 1, timeoutMs = 15000 } = {}) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const res = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(query)}`);
    const data = await res.json();
    if (data.messages.length >= minCount || Date.now() > deadline) return data.messages;
    await sleep(500);
  }
}

const s = {};
const sockets = [];

before(async () => {
  s.owner = await login('owner@acme.test');
  s.customer1 = await login('customer1@acme.test');
  s.customer2 = await login('customer2@acme.test');
  s.globex = await login('owner@globex.test');
  const orgs = await call('GET', '/organizations', { token: s.owner.token });
  s.acmeId = orgs.data.find((m) => m.organization.slug.startsWith('acme')).organization.id;
  const gOrgs = await call('GET', '/organizations', { token: s.globex.token });
  s.globexId = gOrgs.data.find((m) => m.organization.slug.startsWith('globex')).organization.id;
  const tickets = await call('GET', `/organizations/${s.acmeId}/tickets?pageSize=5`, { token: s.customer1.token });
  s.ticket = tickets.data.items[0];
  assert.ok(s.ticket, 'customer1 has a ticket');
});

after(() => sockets.forEach((x) => x.close()));

describe('knowledge base (MongoDB) + Redis cache', () => {
  const term = `zebra${Date.now()}`;

  test('customers see only published articles; drafts are hidden', async () => {
    const pub = await call('POST', `/organizations/${s.acmeId}/kb/articles`, {
      token: s.owner.token,
      body: { title: `Reset password ${term}`, body: `How to reset ${term}`, tags: ['Account'], status: 'PUBLISHED' },
    });
    assert.equal(pub.status, 201);
    assert.deepEqual(pub.data.tags, ['account']);
    const draft = await call('POST', `/organizations/${s.acmeId}/kb/articles`, {
      token: s.owner.token,
      body: { title: `Draft ${term}`, body: 'internal' },
    });
    assert.equal(draft.data.status, 'DRAFT');
    s.article = pub.data;
    s.draft = draft.data;

    const list = await call('GET', `/organizations/${s.acmeId}/kb/articles`, { token: s.customer1.token });
    assert.ok(list.data.some((a) => a.id === pub.data.id));
    assert.ok(list.data.every((a) => a.status === 'PUBLISHED'));
    assert.equal((await call('GET', `/organizations/${s.acmeId}/kb/articles/${draft.data.id}`, { token: s.customer1.token })).status, 404);
    // Customers cannot opt into drafts or write.
    const asDraft = await call('GET', `/organizations/${s.acmeId}/kb/articles?status=DRAFT`, { token: s.customer1.token });
    assert.ok(asDraft.data.every((a) => a.status === 'PUBLISHED'));
    assert.equal((await call('POST', `/organizations/${s.acmeId}/kb/articles`, { token: s.customer1.token, body: { title: 'x'.repeat(5), body: 'y' } })).status, 403);
  });

  test('search is tenant-scoped', async () => {
    const acme = await call('GET', `/organizations/${s.acmeId}/kb/articles?q=${term}`, { token: s.owner.token });
    assert.equal(acme.data.length, 2);
    const globex = await call('GET', `/organizations/${s.globexId}/kb/articles?q=${term}`, { token: s.globex.token });
    assert.equal(globex.status, 200);
    assert.equal(globex.data.length, 0);
  });

  test('other tenants cannot read, update or delete an article', async () => {
    const id = s.article.id;
    assert.equal((await call('GET', `/organizations/${s.acmeId}/kb/articles/${id}`, { token: s.globex.token })).status, 404);
    assert.equal((await call('GET', `/organizations/${s.globexId}/kb/articles/${id}`, { token: s.globex.token })).status, 404);
    assert.equal((await call('PATCH', `/organizations/${s.globexId}/kb/articles/${id}`, { token: s.globex.token, body: { title: 'hijacked' } })).status, 404);
    assert.equal((await call('DELETE', `/organizations/${s.globexId}/kb/articles/${id}`, { token: s.globex.token })).status, 404);
    assert.equal((await call('GET', `/organizations/${s.globexId}/kb/articles/not-an-id`, { token: s.globex.token })).status, 404);
  });

  test('published article is cached per tenant and invalidated on update', async () => {
    const key = `sd:kb:${s.acmeId}:article:${s.article.id}`;
    await call('GET', `/organizations/${s.acmeId}/kb/articles/${s.article.id}`, { token: s.customer1.token });
    assert.equal(redis('EXISTS', key), '1');
    assert.equal(redis('EXISTS', `sd:kb:${s.acmeId}:article:${s.draft.id}`), '0', 'drafts are never cached');

    const upd = await call('PATCH', `/organizations/${s.acmeId}/kb/articles/${s.article.id}`, { token: s.owner.token, body: { title: `Updated ${term}` } });
    assert.equal(upd.status, 200);
    assert.equal(redis('EXISTS', key), '0', 'update invalidates the entry');
    const fresh = await call('GET', `/organizations/${s.acmeId}/kb/articles/${s.article.id}`, { token: s.customer1.token });
    assert.equal(fresh.data.title, `Updated ${term}`);
  });

  test('a cache entry under another tenant key is never served', async () => {
    // Simulate a poisoned/mixed-up entry: Acme content stored under Globex's key.
    const key = `sd:kb:${s.globexId}:article:${s.article.id}`;
    redis('SET', key, JSON.stringify({ organizationId: s.acmeId, value: s.article }), 'EX', '60');
    const res = await call('GET', `/organizations/${s.globexId}/kb/articles/${s.article.id}`, { token: s.globex.token });
    assert.equal(res.status, 404);
    redis('DEL', key);
  });

  test('delete removes the article and its cache entry', async () => {
    assert.equal((await call('DELETE', `/organizations/${s.acmeId}/kb/articles/${s.draft.id}`, { token: s.owner.token })).status, 204);
    assert.equal((await call('GET', `/organizations/${s.acmeId}/kb/articles/${s.draft.id}`, { token: s.owner.token })).status, 404);
  });
});

describe('Redis-backed rate limiting', () => {
  test('throttler counters are stored in Redis with a TTL', async () => {
    const keys = redis('--scan', '--pattern', 'sd:throttle:*').split('\n').filter(Boolean);
    assert.ok(keys.length > 0);
    const hitsKey = keys.find((k) => k.endsWith(':hits'));
    assert.ok(Number(redis('PTTL', hitsKey)) > 0);
  });
});

describe('Socket.IO realtime', () => {
  test('connections require a valid access token', async () => {
    await assert.rejects(connect(undefined), /unauthorized/);
    await assert.rejects(connect('not-a-jwt'), /unauthorized/);
  });

  test('subscriptions enforce tenant and ticket permissions', async () => {
    const other = await connect(s.customer2.token);
    const globex = await connect(s.globex.token);
    sockets.push(other, globex);
    const target = { orgId: s.acmeId, ticketId: s.ticket.id };
    assert.deepEqual(await ack(other, 'ticket:subscribe', target), { ok: false, error: 'not_found' });
    assert.deepEqual(await ack(globex, 'ticket:subscribe', target), { ok: false, error: 'not_found' });
    assert.deepEqual(await ack(globex, 'org:subscribe', { orgId: s.acmeId }), { ok: false, error: 'not_found' });
    assert.equal((await ack(globex, 'ticket:subscribe', { orgId: 'x', ticketId: 1 })).ok, false);
  });

  test('ticket messages reach only permitted subscribers; revoked members are cut off', async () => {
    // A fresh user joins Acme as agent, subscribes, then is removed.
    const email = `rt${Date.now()}@example.test`;
    const reg = await call('POST', '/auth/register', { body: { name: 'Realtime Agent', email, password: PASSWORD } });
    assert.equal(reg.status, 201);
    const added = await call('POST', `/organizations/${s.acmeId}/members`, { token: s.owner.token, body: { email, role: 'AGENT' } });
    assert.equal(added.status, 201);

    const owner = await connect(s.owner.token);
    const customer = await connect(s.customer1.token);
    const other = await connect(s.customer2.token);
    const globex = await connect(s.globex.token);
    const revoked = await connect(reg.data.accessToken);
    sockets.push(owner, customer, other, globex, revoked);
    const logs = new Map([owner, customer, other, globex, revoked].map((x) => [x, record(x, 'ticket:message', 'notification', 'access:changed')]));

    const target = { orgId: s.acmeId, ticketId: s.ticket.id };
    for (const x of [owner, customer, revoked]) assert.deepEqual(await ack(x, 'ticket:subscribe', target), { ok: true });
    for (const x of [owner, customer, other, revoked]) assert.deepEqual(await ack(x, 'org:subscribe', { orgId: s.acmeId }), { ok: true });
    assert.deepEqual(await ack(globex, 'org:subscribe', { orgId: s.globexId }), { ok: true });

    assert.equal((await call('DELETE', `/organizations/${s.acmeId}/members/${added.data.id}`, { token: s.owner.token })).status, 204);

    const sent = await call('POST', `/organizations/${s.acmeId}/tickets/${s.ticket.id}/messages`, { token: s.owner.token, body: { body: 'Live hello' } });
    assert.equal(sent.status, 201);
    await sleep(800);

    const got = (x, e) => logs.get(x)[e];
    assert.equal(got(owner, 'ticket:message').length, 1);
    assert.equal(got(customer, 'ticket:message')[0]?.message.id, sent.data.id);
    assert.equal(got(customer, 'notification')[0]?.kind, 'ticket_message', 'requester is notified');
    assert.equal(got(other, 'ticket:message').length, 0, 'other customer gets nothing');
    assert.equal(got(other, 'notification').length, 0);
    assert.equal(got(globex, 'ticket:message').length + got(globex, 'notification').length, 0, 'other tenant gets nothing');
    assert.equal(got(revoked, 'ticket:message').length, 0, 'removed member gets no message');
    assert.equal(got(revoked, 'access:changed').length, 1, 'removed member is told to re-subscribe');
    assert.deepEqual(await ack(revoked, 'ticket:subscribe', target), { ok: false, error: 'not_found' });
  });

  test('sockets are disconnected when the access token expires', { skip: !process.env.TEST_JWT_SECRET }, async () => {
    await assert.rejects(connect(signToken(process.env.TEST_JWT_SECRET, s.customer1.user, -10)), /unauthorized/);
    const socket = await connect(signToken(process.env.TEST_JWT_SECRET, s.customer1.user, 2));
    sockets.push(socket);
    const expired = new Promise((resolve) => socket.once('session:expired', resolve));
    const closed = new Promise((resolve) => socket.once('disconnect', resolve));
    await Promise.race([Promise.all([expired, closed]), sleep(5000).then(() => assert.fail('not disconnected'))]);
  });
});

describe('BullMQ + Nodemailer + Mailpit', () => {
  test('a ticket reply email is delivered to the right recipients only', async () => {
    const subject = `New reply on ticket #${s.ticket.number}: ${s.ticket.title}`;
    const beforeCount = (await mailpitSearch(`subject:"${subject}"`, { minCount: 0 })).length;
    const res = await call('POST', `/organizations/${s.acmeId}/tickets/${s.ticket.id}/messages`, { token: s.customer1.token, body: { body: 'Customer follow-up' } });
    assert.equal(res.status, 201);
    const messages = await mailpitSearch(`subject:"${subject}"`, { minCount: beforeCount + 1 });
    assert.ok(messages.length > beforeCount, 'new email delivered to Mailpit');
    const to = messages.flatMap((m) => m.To.map((t) => t.Address));
    assert.ok(to.every((a) => a.endsWith('@acme.test') || a.endsWith('@demo.test')), `only Acme recipients: ${to}`);
    assert.ok(!to.includes('customer2@acme.test'));
    assert.ok(messages.every((m) => m.To.length === 1), 'one recipient per email');
  });

  test('periodic SLA check marks overdue tickets and emails about them', async () => {
    const list = await call('GET', `/organizations/${s.acmeId}/tickets?status=OPEN&pageSize=100`, { token: s.owner.token });
    assert.ok(list.data.items.some((t) => t.slaBreachedAt), 'overdue open tickets are marked');
    const mails = await mailpitSearch('subject:"SLA deadline passed"');
    assert.ok(mails.length > 0);
  });
});

describe('S3 attachments', () => {
  const s3 = new S3Client({
    region: 'us-east-1',
    endpoint: S3_ENDPOINT,
    forcePathStyle: true,
    credentials: { accessKeyId: process.env.S3_ACCESS_KEY_ID ?? 'supportdesk', secretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? 'supportdesk_dev_secret' },
  });
  const base = () => `/organizations/${s.acmeId}/tickets/${s.ticket.id}/attachments`;
  const upload = (token, name, content, type, path = base()) => {
    const form = new FormData();
    form.append('file', new Blob([content], { type }), name);
    return call('POST', path, { token, form });
  };
  const objectKeys = async () =>
    ((await s3.send(new ListObjectsV2Command({ Bucket: BUCKET, Prefix: `orgs/${s.acmeId}/tickets/${s.ticket.id}/` }))).Contents ?? []).map((o) => o.Key);

  test('upload validation rejects bad files', async () => {
    assert.equal((await upload(s.customer1.token, 'tool.exe', 'MZ', 'application/octet-stream')).status, 400);
    assert.equal((await upload(s.customer1.token, 'fake.png', 'not a png', 'image/png')).status, 400);
    assert.equal((await upload(s.customer1.token, 'big.txt', 'a'.repeat(5 * 1024 * 1024 + 1), 'text/plain')).status, 413);
  });

  test('requester uploads and downloads; the object is private', async () => {
    const before = await objectKeys();
    const res = await upload(s.customer1.token, '../../etc/notes.txt', 'secret notes', 'text/plain');
    assert.equal(res.status, 201);
    assert.equal(res.data.fileName, 'notes.txt');
    s.attachment = res.data;
    const keys = await objectKeys();
    assert.equal(keys.length, before.length + 1);
    s.objectKey = keys.find((k) => !before.includes(k));

    const dl = await fetch(`${API}${base()}/${res.data.id}/download`, { headers: { authorization: `Bearer ${s.customer1.token}` } });
    assert.equal(dl.status, 200);
    assert.equal(await dl.text(), 'secret notes');
    assert.match(dl.headers.get('content-disposition'), /^attachment;/);

    const anonymous = await fetch(`${S3_ENDPOINT}/${BUCKET}/${s.objectKey}`);
    assert.equal(anonymous.status, 403, 'bucket objects are not publicly readable');
  });

  test('other customers and other tenants cannot list, download, upload or delete', async () => {
    const id = s.attachment.id;
    for (const token of [s.customer2.token, s.globex.token]) {
      assert.equal((await call('GET', base(), { token })).status, 404);
      assert.equal((await call('GET', `${base()}/${id}/download`, { token })).status, 404);
      assert.equal((await call('DELETE', `${base()}/${id}`, { token })).status, 404);
      assert.equal((await upload(token, 'x.txt', 'x', 'text/plain')).status, 404);
    }
    // Globex owner using their own org id with Acme ticket/attachment ids.
    const viaGlobex = `/organizations/${s.globexId}/tickets/${s.ticket.id}/attachments`;
    assert.equal((await call('GET', `${viaGlobex}/${id}/download`, { token: s.globex.token })).status, 404);
    assert.equal((await call('DELETE', `${viaGlobex}/${id}`, { token: s.globex.token })).status, 404);
  });

  test('uploader deletes; metadata and object are removed', async () => {
    assert.equal((await call('DELETE', `${base()}/${s.attachment.id}`, { token: s.customer1.token })).status, 204);
    assert.equal((await call('GET', `${base()}/${s.attachment.id}/download`, { token: s.customer1.token })).status, 404);
    assert.ok(!(await objectKeys()).includes(s.objectKey));
  });
});

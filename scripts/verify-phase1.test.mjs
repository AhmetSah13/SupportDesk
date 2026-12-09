// Phase 1 smoke verification against a running API seeded with prisma/seed.ts.
// Run: node --test scripts/verify-phase1.test.mjs   (API_URL defaults to localhost:4100)
// Uses only Node built-ins; replaced by Jest/Supertest suites in Phase 4.
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';

const API = process.env.API_URL ?? 'http://localhost:4100/api';
const PASSWORD = 'Password123!';

async function call(method, path, { token, body, cookie } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(cookie ? { cookie } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  const setCookie = res.headers.get('set-cookie');
  return { status: res.status, data: text ? JSON.parse(text) : null, cookie: setCookie?.split(';')[0] };
}

async function login(email) {
  const res = await call('POST', '/auth/login', { body: { email, password: PASSWORD } });
  assert.equal(res.status, 200, `login ${email}`);
  const orgs = await call('GET', '/organizations', { token: res.data.accessToken });
  const membership = (slug) => orgs.data.find((m) => m.organization.slug === slug);
  return { token: res.data.accessToken, membership };
}

const s = {};
before(async () => {
  for (const [key, email] of Object.entries({
    acmeOwner: 'owner@acme.test',
    acmeAgent: 'agent@acme.test',
    cust1: 'customer1@acme.test',
    cust2: 'customer2@acme.test',
    globexOwner: 'owner@globex.test',
    alex: 'alex@demo.test',
  })) {
    s[key] = await login(email);
  }
  s.acmeId = s.acmeOwner.membership('acme').organization.id;
  s.globexId = s.globexOwner.membership('globex').organization.id;
  const acmeTickets = await call('GET', `/organizations/${s.acmeId}/tickets`, { token: s.acmeOwner.token });
  s.assignedToAgent = acmeTickets.data.items.find((t) => t.assignee?.user.email === 'agent@acme.test');
  s.unassigned = acmeTickets.data.items.find((t) => !t.assignee);
});

describe('authentication', () => {
  test('register, me, refresh rotation, reuse detection and logout', async () => {
    const email = `verify-${Date.now()}@example.test`;
    const reg = await call('POST', '/auth/register', { body: { email, name: 'Verify User', password: 'S3cure-pass!' } });
    assert.equal(reg.status, 201);
    assert.ok(reg.data.accessToken && reg.cookie?.startsWith('sd_refresh='));
    assert.equal(reg.data.user.passwordHash, undefined);

    const me = await call('GET', '/auth/me', { token: reg.data.accessToken });
    assert.equal(me.data.email, email);
    assert.equal((await call('GET', '/auth/me')).status, 401);

    const refreshed = await call('POST', '/auth/refresh', { cookie: reg.cookie });
    assert.equal(refreshed.status, 200);
    assert.notEqual(refreshed.cookie, reg.cookie);

    // Reusing the rotated token is rejected and revokes the whole session family.
    assert.equal((await call('POST', '/auth/refresh', { cookie: reg.cookie })).status, 401);
    assert.equal((await call('POST', '/auth/refresh', { cookie: refreshed.cookie })).status, 401);

    const relogin = await call('POST', '/auth/login', { body: { email, password: 'S3cure-pass!' } });
    assert.equal((await call('POST', '/auth/logout', { cookie: relogin.cookie })).status, 204);
    assert.equal((await call('POST', '/auth/refresh', { cookie: relogin.cookie })).status, 401);
  });

  test('wrong password is rejected', async () => {
    const res = await call('POST', '/auth/login', { body: { email: 'owner@acme.test', password: 'wrong-password' } });
    assert.equal(res.status, 401);
  });
});

describe('tickets and roles', () => {
  test('customer creates and views own ticket, can message it', async () => {
    const created = await call('POST', `/organizations/${s.acmeId}/tickets`, {
      token: s.cust1.token,
      body: { title: 'Verification ticket', description: 'Created by smoke test', priority: 'HIGH' },
    });
    assert.equal(created.status, 201);
    const view = await call('GET', `/organizations/${s.acmeId}/tickets/${created.data.id}`, { token: s.cust1.token });
    assert.equal(view.status, 200);
    assert.equal(view.data.requester.user.email, 'customer1@acme.test');
    const msg = await call('POST', `/organizations/${s.acmeId}/tickets/${created.data.id}/messages`, {
      token: s.cust1.token,
      body: { body: 'Hello' },
    });
    assert.equal(msg.status, 201);
    s.cust1Ticket = created.data;
  });

  test('agent updates assigned ticket but not unassigned ones; customer cannot update', async () => {
    const base = `/organizations/${s.acmeId}/tickets`;
    const ok = await call('PATCH', `${base}/${s.assignedToAgent.id}`, {
      token: s.acmeAgent.token,
      body: { status: 'RESOLVED', priority: 'URGENT' },
    });
    assert.equal(ok.status, 200);
    assert.equal(ok.data.status, 'RESOLVED');
    const denied = await call('PATCH', `${base}/${s.unassigned.id}`, { token: s.acmeAgent.token, body: { status: 'CLOSED' } });
    assert.equal(denied.status, 403);
    const cust = await call('PATCH', `${base}/${s.cust1Ticket.id}`, { token: s.cust1.token, body: { status: 'CLOSED' } });
    assert.equal(cust.status, 403);
  });

  test("customer cannot access another customer's ticket or messages", async () => {
    const base = `/organizations/${s.acmeId}/tickets`;
    assert.equal((await call('GET', `${base}/${s.cust1Ticket.id}`, { token: s.cust2.token })).status, 404);
    assert.equal((await call('GET', `${base}/${s.cust1Ticket.id}/messages`, { token: s.cust2.token })).status, 404);
    const post = await call('POST', `${base}/${s.cust1Ticket.id}/messages`, { token: s.cust2.token, body: { body: 'x' } });
    assert.equal(post.status, 404);
    const list = await call('GET', base, { token: s.cust2.token });
    assert.ok(list.data.items.every((t) => t.requester.user.email === 'customer2@acme.test'));
  });
});

describe('tenant isolation', () => {
  test('other organization cannot read or modify tickets or messages', async () => {
    const t = s.cust1Ticket.id;
    const viaAcme = `/organizations/${s.acmeId}/tickets`;
    const viaGlobex = `/organizations/${s.globexId}/tickets`;
    const token = s.globexOwner.token;
    assert.equal((await call('GET', viaAcme, { token })).status, 404);
    assert.equal((await call('GET', `${viaAcme}/${t}`, { token })).status, 404);
    // Own organization in the URL with a foreign ticket id must not leak either.
    assert.equal((await call('GET', `${viaGlobex}/${t}`, { token })).status, 404);
    assert.equal((await call('GET', `${viaGlobex}/${t}/messages`, { token })).status, 404);
    assert.equal((await call('POST', `${viaGlobex}/${t}/messages`, { token, body: { body: 'x' } })).status, 404);
    assert.equal((await call('PATCH', `${viaGlobex}/${t}`, { token, body: { status: 'CLOSED' } })).status, 404);
  });

  test('cross-tenant assignment is rejected by the API and the database', async () => {
    // Alex is a member of both orgs; the Globex membership must not be assignable to an Acme ticket.
    const foreignMembershipId = s.alex.membership('globex').id;
    const res = await call('PATCH', `/organizations/${s.acmeId}/tickets/${s.unassigned.id}/assignee`, {
      token: s.acmeOwner.token,
      body: { assigneeMembershipId: foreignMembershipId },
    });
    assert.equal(res.status, 400);

    const sameOrg = await call('PATCH', `/organizations/${s.acmeId}/tickets/${s.unassigned.id}/assignee`, {
      token: s.acmeOwner.token,
      body: { assigneeMembershipId: s.alex.membership('acme').id },
    });
    assert.equal(sameOrg.status, 200);

    // Database backstop: bypass the API and attempt the cross-tenant link directly.
    const sql = `UPDATE "Ticket" SET "assigneeMembershipId"='${foreignMembershipId}' WHERE id='${s.unassigned.id}';`;
    let dbError = '';
    try {
      execFileSync('docker', ['exec', 'supportdesk-postgres', 'psql', '-U', 'supportdesk', '-d', 'supportdesk',
        '-v', 'ON_ERROR_STOP=1', '-c', sql], { stdio: 'pipe' });
    } catch (error) {
      dbError = String(error.stderr);
    }
    assert.match(dbError, /Ticket_assigneeMembershipId_organizationId_fkey/);
  });
});

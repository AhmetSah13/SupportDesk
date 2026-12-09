// Phase 2 focused checks against a running API seeded with prisma/seed.ts:
// ticket list pagination/search, GraphQL tenant isolation, security headers.
// Run: node --test scripts/verify-phase2.test.mjs   (API_URL defaults to localhost:4100)
import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';

const API = process.env.API_URL ?? 'http://localhost:4100/api';
const PASSWORD = 'Password123!';

async function call(method, path, { token, body } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, data: text ? JSON.parse(text) : null, headers: res.headers };
}

const gql = (token, query, variables) => call('POST', '/graphql', { token, body: { query, variables } });

async function login(email) {
  const res = await call('POST', '/auth/login', { body: { email, password: PASSWORD } });
  assert.equal(res.status, 200, `login ${email}`);
  const orgs = await call('GET', '/organizations', { token: res.data.accessToken });
  const orgId = (slug) => orgs.data.find((m) => m.organization.slug === slug)?.organization.id;
  return { token: res.data.accessToken, orgId, setCookie: res.headers.getSetCookie() };
}

const SUMMARY = 'query ($orgId: ID!) { dashboardSummary(orgId: $orgId) { total open unassigned } }';
const s = {};

before(async () => {
  s.owner = await login('owner@acme.test');
  s.customer = await login('customer1@acme.test');
  s.globexOwner = await login('owner@globex.test');
  s.alex = await login('alex@demo.test');
  s.acmeId = s.owner.orgId('acme');
  s.globexId = s.globexOwner.orgId('globex');
});

describe('security basics', () => {
  test('helmet headers and rate-limit headers are present', async () => {
    const res = await call('GET', '/organizations', { token: s.owner.token });
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.ok(res.headers.get('content-security-policy'));
    assert.ok(res.headers.get('x-ratelimit-limit'), 'throttler headers expected');
  });

  test('login sets an httpOnly SameSite=Strict access cookie for SSR', () => {
    const access = s.owner.setCookie.find((c) => c.startsWith('sd_access='));
    assert.ok(access, 'sd_access cookie expected');
    assert.match(access, /HttpOnly/i);
    assert.match(access, /SameSite=Strict/i);
  });
});

describe('ticket list', () => {
  test('server-side pagination, sorting and search', async () => {
    const base = `/organizations/${s.acmeId}/tickets`;
    const page1 = await call('GET', `${base}?pageSize=5&page=1&sort=number&order=asc`, { token: s.owner.token });
    assert.equal(page1.status, 200);
    assert.equal(page1.data.items.length, 5);
    assert.ok(page1.data.total > 5);
    assert.deepEqual(page1.data.items.map((t) => t.number), [1, 2, 3, 4, 5]);
    const page2 = await call('GET', `${base}?pageSize=5&page=2&sort=number&order=asc`, { token: s.owner.token });
    assert.equal(page2.data.items[0].number, 6);

    const byNumber = await call('GET', `${base}?q=%233`, { token: s.owner.token });
    assert.ok(byNumber.data.items.some((t) => t.number === 3));
    const byText = await call('GET', `${base}?q=RESET%20MY%20password`, { token: s.owner.token });
    assert.ok(byText.data.items.length >= 1);
    assert.ok(byText.data.items.every((t) => /reset my password/i.test(`${t.title} ${t.description}`)));

    const unassigned = await call('GET', `${base}?assignee=unassigned&pageSize=100`, { token: s.owner.token });
    assert.ok(unassigned.data.items.every((t) => t.assignee === null));

    const invalid = await call('GET', `${base}?pageSize=1000`, { token: s.owner.token });
    assert.equal(invalid.status, 400);
  });

  test('customers only page through their own tickets, even with staff filters', async () => {
    const res = await call('GET', `/organizations/${s.acmeId}/tickets?assignee=unassigned&pageSize=100`, {
      token: s.customer.token,
    });
    assert.equal(res.status, 200);
    assert.ok(res.data.total > 0);
    assert.ok(res.data.items.every((t) => t.requester.user.email === 'customer1@acme.test'));
  });
});

describe('GraphQL dashboard tenant isolation', () => {
  test('requires authentication', async () => {
    const res = await gql(undefined, SUMMARY, { orgId: s.acmeId });
    assert.equal(res.data.data, null);
    assert.equal(res.data.errors[0].extensions.code, 'UNAUTHENTICATED');
  });

  test('non-members get NOT_FOUND and no data for another organization', async () => {
    const res = await gql(s.globexOwner.token, SUMMARY, { orgId: s.acmeId });
    assert.equal(res.data.data, null);
    assert.equal(res.data.errors[0].extensions.code, 'NOT_FOUND');
  });

  test('summary matches the REST visibility rules (staff vs customer)', async () => {
    const ownerRest = await call('GET', `/organizations/${s.acmeId}/tickets?pageSize=1`, { token: s.owner.token });
    const owner = await gql(s.owner.token, SUMMARY, { orgId: s.acmeId });
    assert.equal(owner.data.data.dashboardSummary.total, ownerRest.data.total);

    const custRest = await call('GET', `/organizations/${s.acmeId}/tickets?pageSize=1`, { token: s.customer.token });
    const cust = await gql(s.customer.token, SUMMARY, { orgId: s.acmeId });
    assert.equal(cust.data.data.dashboardSummary.total, custRest.data.total);
    assert.ok(cust.data.data.dashboardSummary.total < owner.data.data.dashboardSummary.total);
  });

  test('customers cannot read agent workload', async () => {
    const res = await gql(s.customer.token, 'query ($orgId: ID!) { agentWorkload(orgId: $orgId) { name } }', {
      orgId: s.acmeId,
    });
    assert.equal(res.data.data, null);
    assert.equal(res.data.errors[0].extensions.code, 'FORBIDDEN');
  });

  test('one document querying two organizations returns each tenant its own data', async () => {
    const query = `query ($a: ID!, $b: ID!) {
      acme: dashboardSummary(orgId: $a) { total }
      globex: dashboardSummary(orgId: $b) { total }
      acmeLoad: agentWorkload(orgId: $a) { name }
      globexLoad: agentWorkload(orgId: $b) { name }
    }`;
    const res = await gql(s.alex.token, query, { a: s.acmeId, b: s.globexId });
    assert.equal(res.data.errors, undefined);
    const restTotal = async (orgId) =>
      (await call('GET', `/organizations/${orgId}/tickets?pageSize=1`, { token: s.alex.token })).data.total;
    assert.equal(res.data.data.acme.total, await restTotal(s.acmeId));
    assert.equal(res.data.data.globex.total, await restTotal(s.globexId));
    assert.ok(res.data.data.acmeLoad.some((m) => m.name === 'Aaron Agent'));
    assert.ok(res.data.data.globexLoad.every((m) => m.name !== 'Aaron Agent'));
  });

  test('trend returns one point per day and validates the range', async () => {
    const ok = await gql(s.owner.token, 'query ($orgId: ID!) { ticketTrend(orgId: $orgId, days: 14) { date created resolved } }', {
      orgId: s.acmeId,
    });
    assert.equal(ok.data.data.ticketTrend.length, 14);
    const bad = await gql(s.owner.token, 'query ($orgId: ID!) { ticketTrend(orgId: $orgId, days: 1000) { date } }', {
      orgId: s.acmeId,
    });
    assert.equal(bad.data.errors[0].extensions.code, 'BAD_REQUEST');
  });
});

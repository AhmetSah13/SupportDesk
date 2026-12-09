import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

const PASSWORD = 'E2e-Password-1';
const run = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

async function registerViaApi(request: APIRequestContext, email: string, name: string) {
  const res = await request.post('/api/auth/register', { data: { email, name, password: PASSWORD } });
  expect(res.status()).toBe(201);
  return (await res.json()) as { accessToken: string; user: { id: string } };
}

async function signIn(page: Page, email: string) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/orgs/);
}

test('new user registers, creates an organization, opens a ticket and replies', async ({ page }) => {
  const id = run();
  await page.goto('/register');
  await page.getByLabel('Full name').fill('E2E Owner');
  await page.getByLabel('Email').fill(`owner-${id}@e2e.test`);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();

  await expect(page).toHaveURL(/\/orgs$/);
  await page.getByLabel('Organization name').fill(`E2E Org ${id}`);
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page).toHaveURL(/\/orgs\/[0-9a-f-]{36}\/dashboard/);

  await page.getByRole('link', { name: 'Tickets' }).first().click();
  await page.getByRole('button', { name: 'New ticket' }).click();
  await page.getByLabel('Title').fill('Invoice download fails');
  await page.getByLabel('Description').fill('The PDF link returns an error.');
  await page.getByRole('button', { name: 'Create ticket' }).click();
  // Creating a ticket opens its detail page.
  await expect(page).toHaveURL(/\/tickets\/[0-9a-f-]{36}$/);

  await expect(page.getByRole('heading', { name: 'Invoice download fails' })).toBeVisible();
  await page.getByLabel('Reply').fill('Checking the invoice service now.');
  await page.getByRole('button', { name: 'Send reply' }).click();
  await expect(page.getByRole('list', { name: 'Messages' })).toContainText('Checking the invoice service now.');
});

test('customer sees only own organization data and receives staff replies live', async ({ page, request }) => {
  const id = run();
  const owner = await registerViaApi(request, `owner-${id}@e2e.test`, 'E2E Owner');
  const customerEmail = `customer-${id}@e2e.test`;
  await registerViaApi(request, customerEmail, 'E2E Customer');
  const outsider = await registerViaApi(request, `outsider-${id}@e2e.test`, 'E2E Outsider');
  const ownerAuth = { Authorization: `Bearer ${owner.accessToken}` };

  const org = await (await request.post('/api/organizations', { headers: ownerAuth, data: { name: `E2E Shop ${id}` } })).json();
  const orgId: string = org.organization.id;
  const otherOrg = await (
    await request.post('/api/organizations', {
      headers: { Authorization: `Bearer ${outsider.accessToken}` },
      data: { name: `E2E Other ${id}` },
    })
  ).json();
  expect(
    (await request.post(`/api/organizations/${orgId}/members`, { headers: ownerAuth, data: { email: customerEmail, role: 'CUSTOMER' } })).status(),
  ).toBe(201);

  await signIn(page, customerEmail);
  await page.goto(`/orgs/${orgId}/tickets`);
  await page.getByRole('button', { name: 'New ticket' }).click();
  await page.getByLabel('Title').fill('Order never arrived');
  await page.getByLabel('Description').fill('Tracking has not updated for a week.');
  await page.getByRole('button', { name: 'Create ticket' }).click();
  // Creating a ticket opens its detail page.
  await expect(page).toHaveURL(/\/tickets\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('heading', { name: 'Order never arrived' })).toBeVisible();
  // Customers get no staff controls.
  await expect(page.getByRole('link', { name: 'Members' })).toHaveCount(0);

  const ticketId = page.url().split('/').pop()!;
  const reply = await request.post(`/api/organizations/${orgId}/tickets/${ticketId}/messages`, {
    headers: ownerAuth,
    data: { body: 'A replacement is on its way.' },
  });
  expect(reply.status()).toBe(201);
  // Delivered over Socket.IO: no reload.
  await expect(page.getByRole('list', { name: 'Messages' })).toContainText('A replacement is on its way.');

  // Another tenant's organization is indistinguishable from a missing one.
  await page.goto(`/orgs/${otherOrg.organization.id}/tickets`);
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
});

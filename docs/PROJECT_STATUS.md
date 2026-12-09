# SupportDesk — Project Status

**Current phase:** Phase 4 implemented (2026-12-09), awaiting review. Phases 1–3 accepted. Not a git repository; nothing committed.

## Layout
```
apps/api          NestJS 12 API (Prisma 7, Passport, Swagger)
apps/web          Next.js 16 App Router frontend
packages/shared   Shared role/status/priority constants and API DTO types
scripts/          Phase 1 smoke verification (node:test)
docker-compose.yml  PostgreSQL 17 (project "supportdesk")
```

## Ports (chosen to avoid other local projects)
| Service    | Port |
|------------|------|
| Web        | 3100 |
| API        | 4100 (`/api`, Swagger at `/api/docs`) |
| PostgreSQL | 127.0.0.1:55432 |

## Local setup
```bash
pnpm install
pnpm db:up                      # starts supportdesk-postgres
# create apps/api/.env (git-ignored) with:
#   DATABASE_URL=postgresql://supportdesk:supportdesk_dev_password@127.0.0.1:55432/supportdesk?schema=public
#   JWT_ACCESS_SECRET=<at least 32 random characters>
#   optional: PORT=4100 WEB_ORIGIN=http://localhost:3100 JWT_ACCESS_TTL_SECONDS=900
#             REFRESH_TOKEN_TTL_DAYS=7 COOKIE_SECURE=false
# optional root .env overrides POSTGRES_USER/PASSWORD/DB/PORT (see .env.example)
pnpm build:shared
pnpm --filter @supportdesk/api prisma:deploy
pnpm --filter @supportdesk/api prisma:seed   # WARNING: wipes app tables
pnpm dev:api    # http://localhost:4100/api/docs
pnpm dev:web    # http://localhost:3100
pnpm verify:api # smoke tests against the running, freshly seeded API
```

Seed users (synthetic, password `Password123!`): `owner@acme.test`, `agent@acme.test`,
`customer1@acme.test`, `customer2@acme.test`, `owner@globex.test`, `agent@globex.test`,
`customer@globex.test`, and `alex@demo.test` (ADMIN in Acme, AGENT in Globex).

## Key design decisions
- **Tenant context:** org-scoped routes `/api/organizations/:orgId/...`. `OrgMembershipGuard` loads the caller's
  membership from the DB; services filter by that membership's `organizationId`. Non-members get 404.
- **DB-level isolation:** tickets/messages reference memberships and tickets via composite FKs
  `(x, organizationId) → (id, organizationId)`, so cross-tenant links are rejected by PostgreSQL too.
- **Permissions:** OWNER/ADMIN manage members, assign, and update any ticket. AGENT sees all org tickets and
  updates only tickets assigned to them. CUSTOMER sees/messages only own tickets. Only owners grant/manage OWNER;
  the last owner cannot be removed or demoted.
- **Auth:** 15-min HS256 access JWT (memory only on the client) + opaque refresh token in an httpOnly,
  SameSite=Strict cookie scoped to `/api/auth`, stored as SHA-256 hash, rotated on every use; reuse revokes
  all sessions of the user. Passwords: Node `scrypt` (no native addon builds).
- **Web → API:** Next.js rewrite proxies `/api/*`, keeping the refresh cookie first-party.
- **Active organization:** selected via the URL (`/orgs/[orgId]`); switching is a route change.

## Verification (2026-12-09)
- `pnpm typecheck` and `pnpm build`: pass for all three packages.
- `node --test scripts/verify-phase1.test.mjs`: **7/7 pass** — auth (register, me, refresh rotation, reuse
  detection, logout, wrong password), customer create/view/message, agent assigned-only updates, customer
  isolation, cross-org read/modify/message denial, cross-tenant assignment rejected by API (400) and DB (FK error).
- Browser (Playwright MCP, manual): login, session restore from cookie, org selection and switching,
  ticket list (customer sees only own), ticket creation, detail, message, owner assign + status update, logout.

## Known limitations / blockers
- `.env` files could not be written by the assistant (local permission rules); create `apps/api/.env` manually.
- Smoke tests mutate seed data; re-seed for a clean run. Proper Jest/Supertest suites are Phase 4.
- No CSRF token (SameSite=Strict cookies and Bearer-only API auth mitigate). Rate limiting/helmet/pagination added in Phase 2.
- Members are added by email of an already-registered user (no invitations). Member UI added in Phase 2.
- Refresh-token reuse detection logs out other tabs if two tabs refresh with the same cookie simultaneously.
- Prisma CLI shows an upgrade notice for 8.0.0-rc; stable 7.10.1 is intentionally used.


---

## Phase 2 — Full Stack Experience (implemented 2026-12-09, awaiting review)

**Frontend:** Tailwind v4 + shadcn/ui (radix-nova preset, custom indigo primary and chart palette), next-themes
dark/light/system, responsive sidebar shell (collapsible, mobile sheet), loading/empty/error states.
TanStack Query (keys `['org', orgId, ...]`; other-org entries removed on switch; `placeholderData` only reused
within the same org; org subtree keyed by orgId; query cache and Next router cache cleared when the user changes).
Zustand for UI state only (sidebar). React Hook Form + Zod for every form. Recharts via shadcn chart:
created vs. resolved trend, by status, agent workload (staff) / by priority (customers).

**SSR:** API sets `sd_access` (httpOnly, SameSite=Strict, path `/`, access-token TTL) alongside the refresh cookie.
Server Components forward it as a Bearer header; the API still authenticates only from the Authorization header,
and the refresh token is never used server-side. Root layout resolves the user; org layout resolves memberships
(real 404 for known non-members); dashboard (GraphQL), ticket list (from URL params), ticket detail and members
pages prefetch and hydrate. Expired cookie → pages fall back to client fetching after the browser refresh.

**API:** GraphQL (Apollo, code-first) at `/api/graphql`: `dashboardSummary`, `ticketTrend(days 7–90)`,
`agentWorkload` (staff only), all behind `OrgMembershipGuard`. Memberships are stored per orgId on the request, so a
document querying two orgs cannot mix tenants. Error codes normalized (NOT_FOUND, FORBIDDEN, …), stack traces and
`originalError` stripped, introspection off in production. Ticket list: `q` (title/description or `#number`),
`status`, `priority`, `assignee` (me/unassigned/id, staff only), `sort`, `order`, `page`, `pageSize` (max 100);
response `{items,total,page,pageSize}` (breaking change, web and smoke tests updated). Helmet 8.3.0 (9.0.0 is
newer than pnpm's minimum release age). @nestjs/throttler: 300 req/min per IP, 20/min for login/register;
`trust proxy` = loopback (Next.js proxy). Migration `ticket_resolved_at`: nullable `resolvedAt`, maintained on status
changes, plus `(organizationId, createdAt)` index. Seed adds deterministic synthetic history.

### Verification (2026-12-09)
- `pnpm typecheck` and `pnpm build`: pass (all packages).
- `pnpm verify:api` (Phase 1, adapted to paginated list): 7/7 pass. `pnpm verify:phase2`: 10/10 pass.
- Browser (Playwright, fresh context): login/register validation and API errors, dashboard charts, SSR HTML
  contains data, org switch (sampled DOM during switch: no Acme rows under Globex), search, reply, status change,
  add/remove member and friendly 409, customer view (no Members nav, no workload), non-member org → 404,
  logout → login as another user, logout clears both cookies, dark mode and mobile layout.

### Known limitations
- `apps/api/.env` still must be created manually (assistant cannot access env files). Verification used the
  documented local DATABASE_URL and an ephemeral JWT secret passed on the command line.
- Rate limiting is in-memory and per IP; SSR calls from the Next server share one bucket; `trust proxy` needs
  review for real deployments. Running the smoke suites repeatedly within a minute hits the 20/min login limit.
- GraphQL trend buckets by UTC day in Node (fine at this scale; SQL aggregation later if needed).
- `next/font/google` (Geist) needs network access at build time.
- Members are still added by email of an already registered user (no invitations).

---

## Phase 3 — Extended Integrations (implemented 2026-12-09, awaiting review)

**Infrastructure (docker-compose, loopback-only ports):** MongoDB 8.0 (57017), Redis 8.4 (56379, `noeviction` for
BullMQ), Mailpit 1.34 (SMTP 51025, UI 58025), RustFS 1.0.7 as S3-compatible storage (59000, console 59001) plus a
one-shot `s3-init` (aws-cli) that creates the bucket. MinIO was not used: its Docker Hub images are no longer published.

**API modules:** `redis` (shared ioredis client + Redis throttler storage), `kb` (Mongoose, `KbCache`),
`notifications` (BullMQ queues/workers, Nodemailer), `realtime` (Socket.IO gateway), `attachments` (AWS SDK v3 S3).
Migration `phase3_attachments_sla`: `Attachment` table with composite tenant FKs to Ticket/Membership, and
`Ticket.slaBreachedAt`. `TicketDto` gains `slaBreachedAt`. New env vars (see README); only S3 credentials have no
default, and both or neither must be set (neither = AWS default credential chain).

**Web:** Knowledge base list/search/detail with staff create/edit/delete (same shadcn components, RHF + Zod),
nav item for all members; ticket detail gets live messages, an attachments card (upload/download/delete) and an
"SLA breached" badge; toasts for live notifications. One socket per active organization (`RealtimeProvider`).

**Key decisions**
- Tenant key everywhere: Mongo documents, Redis keys (`sd:kb:<orgId>:…`), socket rooms (`org:<orgId>:…`) and S3 keys
  (`orgs/<orgId>/…`) all embed the organization id taken from the caller's membership, never from client input alone.
- Only PUBLISHED KB content is cached; cached entries carry their organization id and are rejected on mismatch.
- Socket.IO is subscribe-only for clients; all writes stay in REST. Emits re-verify recipients' memberships in one
  query, which covers removed members and role changes without coupling the members service to the gateway.
- Attachment downloads are streamed through the API (no presigned URLs) so every download is authorized.
- Encryption at rest is the bucket default (Terraform) rather than a per-request SSE header, which RustFS rejects
  without a master key.
- Rate-limit storage fails open (logged) when Redis is down; KB cache errors fall back to MongoDB.

### Verification (2026-12-09)
- `pnpm typecheck` and `pnpm build`: pass (all packages), run once after implementation.
- `pnpm verify:phase3` (with `TEST_JWT_SECRET`): **17/17 pass**:
  - KB: customers see only published; drafts 404 for customers; customer cannot write (403); search scoped per tenant;
    other tenant cannot read/update/delete (404 via either org id); malformed id → 404.
  - Cache: published article key created, drafts never cached, update invalidates, a poisoned entry under another
    tenant's key is not served; Redis throttler keys exist with TTL.
  - Socket.IO: no/invalid token rejected; other customer and other tenant cannot subscribe to a ticket or org;
    a message reaches owner + requester only; removed member gets `access:changed` instead of the message and can no
    longer subscribe; expired token rejected and a 2-second token is disconnected with `session:expired`.
  - Email: customer reply → BullMQ → Nodemailer → Mailpit, one recipient per email, only Acme staff; SLA job marked
    overdue tickets and sent SLA emails.
  - Attachments: `.exe`, fake `.png`, >5 MB rejected (400/400/413); path stripped from file name; upload/download by
    requester; anonymous S3 GET → 403; other customer/tenant list/download/upload/delete → 404 (also via own org id);
    uploader delete removes metadata and object.
- Browser (Playwright, dev server): customer ticket detail received an owner reply live without reload; attachment
  upload through the Next.js proxy; customer KB view lists only published articles without staff controls.
- Terraform 1.17.3 (Docker image): `terraform fmt -check` and `terraform validate` (after `init -backend=false`) pass.
  No plan/apply, no AWS credentials used, no AWS resources created.
- Earlier phase suites were not re-run, as instructed.

### Known limitations / blockers
- `apps/api/.env` and `.env.example` could not be read or written by the assistant (permission rules). Add the new
  variables manually (README "Quick start"); verification used command-line env values.
- Socket.IO rooms are per process (no Redis adapter) and BullMQ workers run in the API process: fine for one
  instance, needs the Redis adapter / a worker process to scale out.
- Revoked access stops socket delivery at the next emit; an already-issued access token stays valid for REST and
  sockets until it expires (≤15 min), same as before.
- In React dev StrictMode the first socket is closed by the effect cleanup (one harmless console warning).
- The first SLA run marks the old seed tickets as breached and emails about them (Mailpit only).
- Orphaned S3 objects are possible if S3 delete fails after metadata deletion (logged); no cleanup job.
- KB articles have no per-article access rules beyond draft/published; content is rendered as plain text.

---

## Phase 4 — Testing and Release (implemented 2026-12-09, awaiting review)

**Added (no product features):**
- Jest unit tests in `apps/api/test/unit` (5) and Jest + Supertest + socket.io-client integration tests in `apps/api/test/integration` (5).
  Jest runs with `--experimental-vm-modules` because NestJS 12 ships ESM only. `src/app.setup.ts` holds the HTTP pipeline
  shared by `main.ts` and the tests.
- Vitest + Testing Library in `apps/web/test` (5). Playwright E2E in `e2e/` (2), run against a running stack.
- `GET /api/health/live` and `/api/health/ready` (PostgreSQL check) for container probes.
- Multi-stage, non-root Dockerfiles (`apps/api/Dockerfile` with targets `runtime` and `migrate`; `apps/web/Dockerfile`
  using Next.js `output: 'standalone'`), `.dockerignore`, and the Compose profile `app` (migrate, api, web).
- `.github/workflows/ci.yml` (checks job; integration + E2E job on the Compose stack). Minimal Kustomize manifests in `infra/k8s`.
- README rewritten (architecture, verified results, limitations, screenshots in `docs/screenshots`). `.gitignore` now also
  excludes Playwright output and local AI tool metadata (`.claude/`, `apps/web/AGENTS.md`).

**Verification:** see the README "Verified results" table. Summary: typecheck and build pass; Jest unit 5/5, Supertest
5/5, Vitest 5/5, Playwright 2/2 (against the Compose containers); the Phase 1 (7/7), Phase 2 (10/10) and Phase 3 suites
ran against the Compose API. Phase 3 scored 16/17: the SLA check failed because the data was re-seeded after the API
started and the aligned scheduler had not run yet. It passed after the next scheduled run. Kubernetes manifests passed
kubeconform but were not deployed (no cluster context). actionlint passed, but CI has not been executed. Terraform
was unchanged since Phase 3 validation.

**Notes:** verification used an ephemeral JWT secret and `WEB_PORT=3200`, because an earlier Next dev server still
held port 3100. The assistant was not allowed to stop it.

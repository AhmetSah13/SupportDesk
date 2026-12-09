# SupportDesk

Multi-tenant customer support platform built as a full-stack portfolio project: a NestJS API and a Next.js
App Router frontend in a pnpm workspace, structured as a **modular monolith** (no microservices).

| Dashboard | Ticket list | Ticket detail |
|---|---|---|
| ![Dashboard](docs/screenshots/dashboard.png) | ![Tickets](docs/screenshots/tickets.png) | ![Ticket detail](docs/screenshots/ticket-detail.png) |

Screenshots were taken from the Docker Compose stack with synthetic seed data.

## Features
- Organizations with OWNER / ADMIN / AGENT / CUSTOMER roles per membership. Tenant isolation is enforced by the
  API (a membership guard on every org-scoped REST route and GraphQL field) and by composite foreign keys in PostgreSQL.
- Tickets with conversations, assignment, status and priority, plus search, filters, sorting and server-side pagination.
- Dashboard charts (created vs. resolved, status breakdown, agent workload) served by tenant-scoped GraphQL queries.
- Member management (add by email, change role, remove) that follows the API's permission rules.
- Knowledge base (MongoDB) with drafts, full-text search and a Redis cache for published articles.
- Live ticket messages and notifications over Socket.IO. Email notifications and periodic SLA checks run on BullMQ.
- Private ticket attachments in S3-compatible storage.
- Responsive layout, dark/light/system theme, and loading, empty and error states.

## Architecture

```mermaid
flowchart LR
  B[Browser] -- "HTTP /api/* (same origin)" --> W[Next.js web<br/>SSR + React Query]
  B -- "Socket.IO /realtime (JWT)" --> A
  W -- "rewrite proxy + SSR fetch (Bearer)" --> A[NestJS API<br/>REST · GraphQL · WebSocket]
  A --> PG[(PostgreSQL<br/>Prisma)]
  A --> MG[(MongoDB<br/>knowledge base)]
  A --> RD[(Redis<br/>cache · rate limits · BullMQ)]
  A --> S3[(S3-compatible storage<br/>AWS SDK v3)]
  A -- SMTP --> MP[Mailpit]
```

| Package | Stack |
|---|---|
| `apps/api` | NestJS 12, Prisma 7 + PostgreSQL 17, Passport/JWT, Swagger, GraphQL (Apollo), Helmet, Throttler, Mongoose + MongoDB, Redis (ioredis), BullMQ, Nodemailer, Socket.IO, AWS SDK v3 (S3) |
| `apps/web` | Next.js 16 (App Router), Tailwind CSS v4, shadcn/ui, TanStack Query, Zustand, React Hook Form + Zod, Recharts |
| `packages/shared` | Role/status/priority constants and API DTO types shared by both apps |
| `infra/terraform` | Minimal AWS S3 bucket for attachments (private, encrypted). Validated only, never applied |
| `infra/k8s` | Minimal Kubernetes manifests for the API and web (Deployment, Service, ConfigMap, Secret template, probes) |
| Tests | Jest + Supertest (API), Vitest + Testing Library (web), Playwright (E2E), Node test-runner smoke suites (`scripts/`) |

**Design notes**
- **Tenant context:** routes are `/api/organizations/:orgId/...`. The guard loads the caller's membership, and every
  query filters by that membership's organization id. Non-members get 404, so other tenants' existence is not disclosed.
  The same tenant key is embedded in Mongo documents, Redis keys (`sd:kb:<orgId>:…`), socket rooms and S3 object keys.
- **Auth:** a 15-minute access JWT kept in browser memory and a rotating, httpOnly refresh cookie scoped to `/api/auth`.
  Reusing a refresh token revokes the user's sessions. For server rendering, the API also sets `sd_access`, an
  httpOnly SameSite=Strict copy of the access token. Server Components forward it as a Bearer header, and the API never
  authenticates from cookies.
- **SSR + client cache:** Server Components prefetch data and hydrate TanStack Query under the same keys the client
  uses. Every tenant key starts with `['org', orgId]`, and switching organizations removes other tenants' entries.
- **GraphQL** (`/api/graphql`) serves only the dashboard aggregates. REST is the primary API (Swagger: `/api/docs`).
- **Realtime:** the Socket.IO namespace `/realtime` verifies the JWT in the handshake. The socket is disconnected when
  the token expires. Subscriptions re-check membership and ticket visibility, and every emit re-checks each recipient's
  current membership, so removed members stop receiving events.
- **Attachments:** uploads are limited to 5 MB and checked against an extension allowlist, a matching content type
  and magic bytes. The server generates the object key under `orgs/<orgId>/tickets/<ticketId>/`. Downloads are
  streamed through the API after authorization, and the bucket is never public.
- **Jobs:** the BullMQ queues `ticket-email` (retries, one email per recipient) and `sla-check` (a job scheduler)
  run inside the API process.
- **Health:** `GET /api/health/live` checks only that the process is up. `GET /api/health/ready` also checks
  PostgreSQL. Both are used by Docker and Kubernetes probes.

### Cloud and storage: what is real
| Item | Status |
|---|---|
| AWS SDK v3 S3 client in the API | **Real integration code**, exercised against local S3-compatible storage |
| Local S3-compatible storage | **RustFS** in Docker Compose (MinIO's Docker Hub images are no longer published) |
| Terraform (`infra/terraform`) | **Validated only** (`terraform fmt -check`, `terraform validate`). No plan or apply was run, and no AWS credentials were used |
| Real AWS deployment | **None.** No cloud resources were created. The app has never run against real AWS S3 |

## Quick start (local development)
Requirements: Node.js ≥ 22 (24 LTS used in Docker/CI), pnpm 12, and Docker.

```bash
pnpm install
pnpm db:up                                   # backing services only (ports below)
# Create apps/api/.env (git-ignored) with at least:
#   DATABASE_URL=postgresql://supportdesk:supportdesk_dev_password@127.0.0.1:55432/supportdesk?schema=public
#   JWT_ACCESS_SECRET=<at least 32 random characters>
#   S3_ACCESS_KEY_ID=supportdesk                 # local RustFS defaults from docker-compose.yml
#   S3_SECRET_ACCESS_KEY=supportdesk_dev_secret
# Optional (defaults shown): MONGODB_URI=mongodb://127.0.0.1:57017/supportdesk REDIS_URL=redis://127.0.0.1:56379
#   SMTP_HOST=127.0.0.1 SMTP_PORT=51025 S3_ENDPOINT=http://127.0.0.1:59000 S3_BUCKET=supportdesk-attachments
#   S3_REGION=us-east-1 SLA_CHECK_INTERVAL_SECONDS=300 WEB_ORIGIN=http://localhost:3100 COOKIE_SECURE=false
pnpm build:shared
pnpm --filter @supportdesk/api prisma:deploy
pnpm --filter @supportdesk/api prisma:seed   # WARNING: wipes app tables and loads synthetic data
pnpm dev:api                                 # http://localhost:4100/api
pnpm dev:web                                 # http://localhost:3100
```
Demo users (synthetic, password `Password123!`): `owner@acme.test`, `agent@acme.test`, `customer1@acme.test`,
`owner@globex.test`, `alex@demo.test` (member of both organizations).

| Service (Docker Compose, loopback only) | Port |
|---|---|
| Web / API | 3100 / 4100 |
| PostgreSQL / MongoDB / Redis | 55432 / 57017 / 56379 |
| Mailpit SMTP / UI | 51025 / http://127.0.0.1:58025 |
| S3 (RustFS) API / console | 59000 / 59001 (the one-shot `s3-init` service creates the bucket) |

## Full stack with Docker Compose
The production images (`apps/api/Dockerfile` and `apps/web/Dockerfile`, both multi-stage, non-root, on
`node:24-alpine`) belong to the Compose profile `app`. A one-shot `migrate` service applies Prisma migrations before
the API starts.

```bash
# bash; in PowerShell use: $env:JWT_ACCESS_SECRET = "<32+ random characters>"
export JWT_ACCESS_SECRET="$(openssl rand -hex 32)"
docker compose --profile app up -d --build --wait      # web http://localhost:3100, API http://localhost:4100/api
docker compose --profile app run --rm migrate pnpm exec prisma db seed   # optional synthetic data (wipes app tables)
docker compose --profile app down
```
`WEB_PORT` and `API_PORT` override the published ports, for example if a dev server already uses 3100. Run the seed
before the API starts, or wait for the next SLA check: the scheduler is aligned to its interval (5 minutes by
default) and does not run immediately on restart.

## Tests
| Command | What it runs | Needs |
|---|---|---|
| `pnpm test` | Jest unit tests (API) and Vitest tests (web) | nothing |
| `pnpm test:int` | Jest + Supertest + socket.io-client against the real `AppModule`, in process | `pnpm db:up`, migrated DB, `DATABASE_URL`, `JWT_ACCESS_SECRET`, S3 keys in the environment or `apps/api/.env` |
| `pnpm test:e2e` | Playwright (Chromium) against a running stack (`E2E_BASE_URL`, default `http://localhost:3100`) | Compose `app` profile or the dev servers; `pnpm exec playwright install chromium` |
| `pnpm verify:api`, `verify:phase2`, `verify:phase3` | Earlier smoke suites against a running, freshly seeded API (`TEST_JWT_SECRET` enables the token-expiry socket check) | running API + seed |

Integration and E2E tests create their own uniquely named synthetic users and organizations. They do not modify
the seed data, but they leave those records in the database. The smoke suites do modify seed data, so re-seed
before rerunning them. Login and registration are limited to 20 requests per minute per IP, with counters in Redis.

**Coverage focus:** tenant isolation (guard, cache, REST, GraphQL, UI 404), authentication (forged and missing
tokens, wrong password, refresh rotation and reuse detection), attachment authorization (other customer and other
tenant cannot list, download or delete; disguised executables are rejected), and WebSocket permissions
(handshake auth, subscription checks, delivery only to permitted subscribers).

## CI
`.github/workflows/ci.yml` has two jobs:
1. `checks`: install, typecheck, build, unit tests (Jest and Vitest), and Terraform `fmt -check` / `validate` in
   the official Terraform Docker image.
2. `integration`: starts the full Compose stack, which builds the API and web images, then runs the Supertest and
   Playwright suites. Compose logs and the Playwright report are uploaded on failure.

The JWT secret in CI is generated for each run. No repository secrets are needed.

## Kubernetes (optional, local)
`infra/k8s` holds a minimal Kustomize setup for the API and web: Deployments with startup, liveness and readiness
probes, non-root security contexts and resource limits, plus Services and a ConfigMap. The backing services are not
deployed. The ConfigMap points to the Compose services through `host.docker.internal` (Docker Desktop). The Secret
is never committed. Create it yourself:

```bash
docker compose --profile app build          # images supportdesk-api:local / supportdesk-web:local
kubectl apply -f infra/k8s/namespace.yaml
kubectl -n supportdesk create secret generic supportdesk-secrets \
  --from-literal=JWT_ACCESS_SECRET="$(openssl rand -hex 32)" \
  --from-literal=DATABASE_URL='postgresql://supportdesk:supportdesk_dev_password@host.docker.internal:55432/supportdesk?schema=public' \
  --from-literal=S3_ACCESS_KEY_ID=supportdesk --from-literal=S3_SECRET_ACCESS_KEY=supportdesk_dev_secret
kubectl apply -k infra/k8s
kubectl -n supportdesk port-forward svc/web 3100:3100 & kubectl -n supportdesk port-forward svc/api 4100:4100
```
`secret.example.yaml` is only a template. The manifests have been rendered and schema-validated but never deployed
(see below).

## Verified results (2026-12-09)
| Check | Result |
|---|---|
| `pnpm typecheck` (including test files), `pnpm build` | pass |
| Jest unit (membership guard, upload validation, KB cache tenant check, password hashing) | **5/5** |
| Jest + Supertest integration (auth, tenant isolation ×2, attachments, WebSocket) | **5/5** |
| Vitest (URL param sanitizing ×2, tenant query keys, login form ×2) | **5/5** |
| Playwright E2E against the Compose containers: register → org → ticket → reply; customer isolation + live reply + cross-tenant 404 | **2/2** |
| Docker images build; `docker compose --profile app up --wait` reaches healthy (API readiness includes PostgreSQL) | pass |
| Phase 1 smoke suite against the Compose API | **7/7** |
| Phase 2 suite | **10/10** |
| Phase 3 suite | **16/17** in the full run; the SLA check passed when rerun after the scheduled job had run (see Limitations) |
| Kubernetes: `kubectl kustomize` + kubeconform v0.7.0 (strict, Kubernetes 1.34 schemas) | 7/7 resources valid; **not deployed** |
| GitHub Actions workflow | actionlint clean; **not executed** (no remote repository yet) |
| Terraform `fmt -check` / `validate` | pass (Phase 3, configuration unchanged since) |

## Limitations
- **No real cloud deployment.** Terraform has been validated but never applied. Kubernetes manifests have been
  validated but not run, because no local cluster was enabled.
- The Socket.IO rooms and BullMQ workers live in the API process. Scaling beyond one replica needs the Socket.IO Redis
  adapter and a separate worker process.
- The rate limiter trusts only a loopback proxy hop. Inside Compose or Kubernetes, all browser traffic reaches the API
  through the web container, so it shares one rate-limit bucket. Configure `trust proxy` for real deployments.
- `NEXT_PUBLIC_REALTIME_URL` and the `/api` rewrite target are fixed when the web image is built, so changing them
  requires a rebuild.
- The SLA scheduler is aligned to its interval and does not run immediately after the data changes. This is why the
  Phase 3 SLA check failed once after re-seeding a running API.
- No CSRF token; SameSite=Strict cookies and Bearer-only API authentication mitigate this. There are no member
  invitations: members are added by the email of a registered user.
- An access token stays valid for up to 15 minutes after a member is removed. Socket delivery stops at the next emit.
- An S3 object can be orphaned if its deletion fails after the metadata is deleted (logged; no cleanup job).
- Building the web app needs network access for `next/font/google`.

See `docs/MASTER_PLAN.md` for the roadmap and `docs/PROJECT_STATUS.md` for detailed phase notes.

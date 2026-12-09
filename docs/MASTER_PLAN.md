# SupportDesk — Master Plan

Multi-tenant customer support platform built as a full-stack portfolio project.
Architecture: **modular monolith** (NestJS API + Next.js web in a pnpm workspace). No microservices.

## Phase 1 — Core Application ✅
- Node.js, TypeScript, NestJS, Next.js App Router, pnpm workspaces
- PostgreSQL + Prisma (migrations, synthetic seed)
- Passport.js, JWT access tokens + rotating refresh tokens
- Multi-tenancy and RBAC (OWNER, ADMIN, AGENT, CUSTOMER per membership)
- Organizations, memberships, tickets, basic conversations
- Swagger/OpenAPI, minimal functional frontend, local Docker infrastructure

## Phase 2 — Full Stack Experience ✅
- Tailwind CSS, shadcn/ui, responsive UI, dark/light mode
- TanStack Query, Zustand, React Hook Form, Zod
- Recharts dashboard; GraphQL for a few dashboard queries
- Server/Client Components and SSR where useful
- Search, filtering, sorting, pagination

## Phase 3 — Extended Integrations ✅
- MongoDB + Mongoose: tenant-scoped knowledge base articles
- Redis caching; BullMQ for email notifications and SLA checks
- Socket.IO for live ticket messages and notifications
- Nodemailer + Mailpit
- S3-compatible attachments via AWS SDK (real AWS only with explicit approval)
- Minimal Terraform configuration for S3

## Phase 4 — Testing and Release ✅ (implemented, awaiting review; publication pending approval)
- Focused Jest, Supertest, Vitest and Playwright tests
- Docker Compose for the full stack, GitHub Actions CI
- Optional minimal local Kubernetes deployment
- English README with architecture diagram
- Public GitHub repository (after approval)

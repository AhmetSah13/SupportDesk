# syntax=docker/dockerfile:1
# Build from the repository root:  docker build -f apps/api/Dockerfile -t supportdesk-api .
# Targets: runtime (default, production API) and migrate (prisma migrate deploy / seed).
ARG NODE_IMAGE=node:24-alpine

FROM ${NODE_IMAGE} AS base
RUN npm install -g pnpm@12.28.0 && npm cache clean --force
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/

FROM base AS build
RUN pnpm install --frozen-lockfile --filter "@supportdesk/api..."
COPY packages/shared packages/shared
COPY apps/api apps/api
RUN pnpm --filter @supportdesk/shared build && pnpm --filter @supportdesk/api build

# Production dependencies only, plus the compiled output.
FROM base AS prod
RUN pnpm install --frozen-lockfile --prod --filter "@supportdesk/api..."
COPY --from=build /repo/packages/shared/dist packages/shared/dist
COPY --from=build /repo/apps/api/dist apps/api/dist

# One-shot schema migrations (needs the Prisma CLI, a dev dependency).
FROM build AS migrate
WORKDIR /repo/apps/api
USER node
CMD ["pnpm", "exec", "prisma", "migrate", "deploy"]

FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production PORT=4100
WORKDIR /repo
COPY --from=prod --chown=node:node /repo /repo
WORKDIR /repo/apps/api
USER node
EXPOSE 4100
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4100)+'/api/health/ready').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "dist/main.js"]

# syntax=docker/dockerfile:1
# Build from the repository root:  docker build -f apps/web/Dockerfile -t supportdesk-web .
# API_ORIGIN is baked into the /api rewrite at build time and is also read at
# runtime by Server Components; NEXT_PUBLIC_REALTIME_URL is inlined into the
# browser bundle (the Socket.IO connection goes directly to the API).
ARG NODE_IMAGE=node:24-alpine

FROM ${NODE_IMAGE} AS build
RUN npm install -g pnpm@12.28.0 && npm cache clean --force
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile --filter "@supportdesk/web..."
COPY packages/shared packages/shared
COPY apps/web apps/web
ARG API_ORIGIN=http://api:4100
ARG NEXT_PUBLIC_REALTIME_URL=http://localhost:4100
ENV NEXT_TELEMETRY_DISABLED=1 API_ORIGIN=${API_ORIGIN} NEXT_PUBLIC_REALTIME_URL=${NEXT_PUBLIC_REALTIME_URL}
RUN pnpm --filter @supportdesk/shared build && pnpm --filter @supportdesk/web build

FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3100 HOSTNAME=0.0.0.0
WORKDIR /app
COPY --from=build --chown=node:node /repo/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /repo/apps/web/.next/static ./apps/web/.next/static
USER node
EXPOSE 3100
HEALTHCHECK --interval=10s --timeout=3s --start-period=15s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:3100/login').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "apps/web/server.js"]

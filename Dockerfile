# syntax=docker/dockerfile:1.7
#
# Multi-stage build for Droply.
#   docker build --target signaling -t droply-signaling .
#   docker build --target web       -t droply-web .
# docker-compose.yml builds both.

ARG NODE_VERSION=22-alpine

# ── Dependencies ─────────────────────────────────────────────────────────────
FROM node:${NODE_VERSION} AS deps
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
COPY packages/shared/package.json packages/shared/
COPY packages/transfer-engine/package.json packages/transfer-engine/
COPY apps/signaling-server/package.json apps/signaling-server/
COPY apps/web/package.json apps/web/
RUN npm ci --no-audit --no-fund

# ── Build ────────────────────────────────────────────────────────────────────
FROM deps AS build
# Public, build-time web configuration (never secrets).
ARG VITE_SIGNALING_URL=""
ARG VITE_PUBLIC_APP_URL=""
ENV VITE_SIGNALING_URL=${VITE_SIGNALING_URL} VITE_PUBLIC_APP_URL=${VITE_PUBLIC_APP_URL}
COPY tsconfig.base.json ./
COPY packages packages
COPY apps apps
RUN npm run build

# ── Signaling server runtime ─────────────────────────────────────────────────
FROM node:${NODE_VERSION} AS signaling
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
COPY packages/shared/package.json packages/shared/
COPY apps/signaling-server/package.json apps/signaling-server/
RUN npm ci --omit=dev --no-audit --no-fund --workspace @droply/signaling-server \
  && npm cache clean --force
COPY --from=build /app/apps/signaling-server/dist apps/signaling-server/dist
USER node
EXPOSE 3001
HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:${PORT:-3001}/healthz >/dev/null || exit 1
CMD ["node", "--enable-source-maps", "apps/signaling-server/dist/index.js"]

# ── Web (static files behind Nginx) ──────────────────────────────────────────
FROM nginx:1.27-alpine AS web
COPY deploy/nginx/default.conf /etc/nginx/conf.d/default.conf
COPY deploy/nginx/security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=3s --retries=3 CMD wget -qO- http://127.0.0.1:8080/ >/dev/null || exit 1

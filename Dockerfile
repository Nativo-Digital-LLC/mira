# ─── Stage 1: Build Backend ───────────────────────────────────────────────────
FROM node:24.24.0-alpine3.24@sha256:0a86784c21bbebb1d901d01fcfb06659da580c0d7e81a712d93e4fa2fb3a89f0 AS backend-builder
WORKDIR /build/backend

COPY backend/package*.json backend/.npmrc ./
RUN npm ci

COPY backend/ ./
RUN npm run build

# ─── Stage 2: Build Frontend ──────────────────────────────────────────────────
FROM node:24.24.0-alpine3.24@sha256:0a86784c21bbebb1d901d01fcfb06659da580c0d7e81a712d93e4fa2fb3a89f0 AS frontend-builder
WORKDIR /build/frontend

COPY frontend/package*.json frontend/.npmrc ./
RUN npm ci

# Optional: public DSN for frontend error reports, and where to upload the source maps that make them readable.
# The token is a secret: docker build --secret id=sentry_auth_token,env=SENTRY_AUTH_TOKEN
ARG VITE_SENTRY_DSN=""
ARG SENTRY_ORG=""
ARG SENTRY_PROJECT=""
COPY frontend/ ./
RUN --mount=type=secret,id=sentry_auth_token \
    SENTRY_AUTH_TOKEN="$(cat /run/secrets/sentry_auth_token 2>/dev/null)" npm run build

# ─── Stage 3: Runtime ─────────────────────────────────────────────────────────
FROM node:24.24.0-alpine3.24@sha256:0a86784c21bbebb1d901d01fcfb06659da580c0d7e81a712d93e4fa2fb3a89f0 AS runtime

RUN apk add --no-cache nginx su-exec tzdata
ENV NODE_ENV=production \
    TZ="America/Santo_Domingo" \
    DATA_DIR=/app/data \
    MIRA_IN_DOCKER=1

WORKDIR /app/backend
COPY backend/package*.json backend/.npmrc ./
RUN npm ci --omit=dev
COPY --from=backend-builder /build/backend/dist ./dist

COPY --from=frontend-builder /build/frontend/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/nginx.conf
# The content policy lets the panel talk only to Mira, and to Sentry when it is configured
ARG VITE_SENTRY_DSN=""
RUN sed -i "s|SENTRY_ORIGIN|$(echo "$VITE_SENTRY_DSN" | sed -E 's|^(https?://)[^@]*@([^/]+)/.*$|\1\2|')|" /etc/nginx/nginx.conf
RUN mkdir -p /var/lib/nginx/tmp

COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

# SQLite database and encryption key
VOLUME ["/app/data"]
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD wget -q -O /dev/null http://127.0.0.1/health || exit 1
ENTRYPOINT ["/entrypoint.sh"]

# ─── Stage 1: Build Backend ───────────────────────────────────────────────────
FROM node:24.24.0-alpine3.24 AS backend-builder
WORKDIR /build/backend

COPY backend/package*.json backend/.npmrc ./
RUN npm ci

COPY backend/ ./
RUN npm run build

# ─── Stage 2: Build Frontend ──────────────────────────────────────────────────
FROM node:24.24.0-alpine3.24 AS frontend-builder
WORKDIR /build/frontend

COPY frontend/package*.json frontend/.npmrc ./
RUN npm ci

# Optional: public DSN for frontend error reports
ARG VITE_SENTRY_DSN=""
COPY frontend/ ./
RUN npm run build

# ─── Stage 3: Runtime ─────────────────────────────────────────────────────────
FROM node:24.24.0-alpine3.24 AS runtime

RUN apk add --no-cache nginx tzdata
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
RUN mkdir -p /var/lib/nginx/tmp

COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

# SQLite database and encryption key
VOLUME ["/app/data"]
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD wget -q -O /dev/null http://127.0.0.1/health || exit 1
ENTRYPOINT ["/entrypoint.sh"]

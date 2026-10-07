# ============================================================
# شجرة العائلة — Production Dockerfile (multi-stage)
# ============================================================

# --- 1) الاعتماديات ---
FROM node:22-bookworm-slim AS deps
WORKDIR /app
# IPv4 أولًا: الخادم الحالي لا يملك مسار IPv6 موثوقًا أثناء npm ci.
ENV NODE_OPTIONS=--dns-result-order=ipv4first
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json .npmrc ./
# cache mount لاستئناف التنزيل عبر عمليات البناء المتكرّرة
RUN --mount=type=cache,target=/root/.npm npm ci

# --- 2) البناء ---
FROM node:22-bookworm-slim AS builder
WORKDIR /app
ARG APP_BUILD_COMMIT=unknown
ARG APP_BUILD_DATE=unknown
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/*
ENV NEXT_TELEMETRY_DISABLED=1
ENV NODE_OPTIONS=--dns-result-order=ipv4first
ENV APP_BUILD_COMMIT=${APP_BUILD_COMMIT}
ENV APP_BUILD_DATE=${APP_BUILD_DATE}
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN mkdir -p public
RUN npx prisma generate
RUN npm run build
# إزالة اعتماديات التطوير مع إبقاء prisma/tsx (اللازمة وقت التشغيل)
RUN npm prune --omit=dev
RUN npx prisma generate

# --- 3) التشغيل ---
FROM node:22-bookworm-slim AS runner
WORKDIR /app
ARG APP_BUILD_COMMIT=unknown
ARG APP_BUILD_DATE=unknown
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates gosu wget \
    && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    STORAGE_DIR=/app/storage \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    APP_BUILD_COMMIT=${APP_BUILD_COMMIT} \
    APP_BUILD_DATE=${APP_BUILD_DATE}

RUN groupadd -g 1001 app && useradd -u 1001 -g app -m app

COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/.next ./.next
COPY --from=builder /app/public ./public
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/next.config.mjs ./next.config.mjs
COPY --from=builder /app/prisma ./prisma
COPY scripts/entrypoint.sh /usr/local/bin/entrypoint.sh
RUN chmod +x /usr/local/bin/entrypoint.sh \
    && mkdir -p /app/storage/uploads /app/storage/backups \
    && chown -R app:app /app/storage /app/.next

EXPOSE 3000
ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
CMD ["npm", "run", "start"]

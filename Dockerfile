# ============================================================
# شجرة العائلة — Production Dockerfile (multi-stage)
# ============================================================

# --- 1) الاعتماديات ---
FROM node:20-bookworm-slim AS deps
WORKDIR /app
# تفضيل IPv6 لتفادي بطء IPv4 على بعض الشبكات أثناء التنزيل
ENV NODE_OPTIONS=--dns-result-order=ipv6first
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json .npmrc ./
# cache mount لاستئناف التنزيل عبر عمليات البناء المتكرّرة
RUN --mount=type=cache,target=/root/.npm npm ci

# --- 2) البناء ---
FROM node:20-bookworm-slim AS builder
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/*
ENV NEXT_TELEMETRY_DISABLED=1
ENV NODE_OPTIONS=--dns-result-order=ipv6first
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npx prisma generate
RUN npm run build
# إزالة اعتماديات التطوير مع إبقاء prisma/tsx (اللازمة وقت التشغيل)
RUN npm prune --omit=dev
RUN npx prisma generate

# --- 3) التشغيل ---
FROM node:20-bookworm-slim AS runner
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates gosu wget \
    && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    STORAGE_DIR=/app/storage \
    PORT=3000 \
    HOSTNAME=0.0.0.0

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

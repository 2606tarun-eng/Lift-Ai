# syntax=docker/dockerfile:1

# LiftGuard AI web app (Next.js App Router). Used by the optional `frontend`
# profile in docker-compose.yml. NEXT_PUBLIC_* values are inlined at build time.

FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM node:22-alpine AS builder
WORKDIR /app
ARG NEXT_PUBLIC_API_BASE_URL=http://localhost:8000
ARG NEXT_PUBLIC_SUPABASE_URL=
ARG NEXT_PUBLIC_SUPABASE_ANON_KEY=
ENV NEXT_PUBLIC_API_BASE_URL=$NEXT_PUBLIC_API_BASE_URL \
    NEXT_PUBLIC_SUPABASE_URL=$NEXT_PUBLIC_SUPABASE_URL \
    NEXT_PUBLIC_SUPABASE_ANON_KEY=$NEXT_PUBLIC_SUPABASE_ANON_KEY \
    NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0
RUN addgroup -S liftguard && adduser -S liftguard -G liftguard
COPY --from=builder --chown=liftguard:liftguard /app/package.json ./package.json
COPY --from=builder --chown=liftguard:liftguard /app/node_modules ./node_modules
COPY --from=builder --chown=liftguard:liftguard /app/.next ./.next
COPY --from=builder --chown=liftguard:liftguard /app/public ./public
COPY --from=builder --chown=liftguard:liftguard /app/next.config.ts ./next.config.ts
USER liftguard
EXPOSE 3000
CMD ["npm", "run", "start"]

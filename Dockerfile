ARG BUN_VERSION=1.5.0

FROM oven/bun:${BUN_VERSION} AS base
WORKDIR /app
RUN chown bun:bun /app
ENV PORT=3000 \
    ROOM_TTL_MINUTES=30 \
    GATE_PROP_RUNS=10000 \
    BUN_RUNTIME_TRANSPILER_CACHE_PATH=0
EXPOSE 3000
USER bun

FROM base AS deps
COPY --chown=bun:bun package.json bun.lock ./
COPY --chown=bun:bun packages/engine/package.json packages/engine/
COPY --chown=bun:bun packages/protocol/package.json packages/protocol/
COPY --chown=bun:bun packages/content/package.json packages/content/
COPY --chown=bun:bun apps/server/package.json apps/server/
COPY --chown=bun:bun apps/web/package.json apps/web/
RUN bun install --frozen-lockfile

FROM base AS dev
ENV NODE_ENV=development
RUN mkdir -p /app/apps/web/dist
COPY --from=deps --chown=bun:bun /app/node_modules ./node_modules
CMD ["bun", "run", "dev"]

FROM base AS ci
ENV NODE_ENV=test
COPY --from=deps --chown=bun:bun /app/node_modules ./node_modules
COPY --from=deps --chown=bun:bun /home/bun/.bun /home/bun/.bun
COPY --chown=bun:bun . .
CMD ["bun", "run", "gate"]

FROM base AS prod
ENV NODE_ENV=production
COPY --from=deps --chown=bun:bun /app/node_modules ./node_modules
COPY --chown=bun:bun . .
RUN bun run build
CMD ["bun", "run", "start"]

# syntax=docker/dockerfile:1.7
#
# One image, two commands: the app container runs `node server.js`, the worker
# runs `node dist/worker.mjs`. Sharing the image keeps the two from drifting
# apart on lib/, and the stack rebuilds with one `docker compose build`.
#
# Debian slim, not Alpine: the Claude Agent SDK ships a glibc binary, sharp's
# prebuilt libvips is glibc, and Tesseract/poppler are one apt line here.
#
# public/fonts/sf-pro.woff2 is gitignored (Apple's licence), so it is NOT in a
# fresh checkout: build it into the checkout once with scripts/subset-font.sh
# before `docker compose build`. Without it the app falls back to system fonts.

ARG NODE_IMAGE=node:22-bookworm-slim

FROM ${NODE_IMAGE} AS base
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
ENV NPM_CONFIG_FUND=false NPM_CONFIG_AUDIT=false NPM_CONFIG_UPDATE_NOTIFIER=false
WORKDIR /app

# Full install, dev dependencies included: needed to build.
FROM base AS deps
ENV NODE_ENV=development
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --include=dev

# Production-only install: the runtime's node_modules. The worker imports
# packages Next's standalone tracing never sees, so it needs the whole set.
FROM base AS prod-deps
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev

FROM base AS build
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build
RUN node scripts/build-worker.mjs

FROM base AS runtime
# tesseract: offline OCR fallback when Claude is unavailable.
# poppler-utils: pdftoppm renders PDF receipts to images.
RUN apt-get update \
 && apt-get install -y --no-install-recommends tesseract-ocr tesseract-ocr-eng poppler-utils ca-certificates \
 && rm -rf /var/lib/apt/lists/*

ENV PORT=3000 HOSTNAME=0.0.0.0 UPLOAD_DIR=/data/uploads MIGRATIONS_DIR=/app/drizzle

COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
# Standalone output is a whole app root; copied over the production install
# (both come from the same lockfile, so overlapping packages are identical).
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/drizzle ./drizzle
COPY --chown=node:node docker/entrypoint.sh /usr/local/bin/entrypoint.sh
RUN chmod +x /usr/local/bin/entrypoint.sh && mkdir -p /data/uploads && chown -R node:node /data

USER node
EXPOSE 3000
ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
CMD ["node", "server.js"]

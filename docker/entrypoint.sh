#!/bin/sh
# Shared entrypoint for the app and worker containers.
#
# Only the app sets RUN_MIGRATIONS, so the two never race to migrate. The
# app migrates before it serves; a failure exits non-zero and compose's
# restart policy retries instead of serving against an old schema. The worker
# waits for the app to be healthy (depends_on), so it always sees the new one.
set -e

case "${RUN_MIGRATIONS:-}" in
  1|true|yes)
    echo "[entrypoint] applying migrations"
    node /app/dist/migrate.mjs
    ;;
esac

# Anthropic credentials in the environment would make the Claude CLI bill an
# API account instead of the subscription. lib/ai refuses them too; failing
# here makes the mistake obvious in `docker logs` straight away.
if [ -n "${ANTHROPIC_API_KEY:-}" ] || [ -n "${ANTHROPIC_AUTH_TOKEN:-}" ]; then
  echo "[entrypoint] refusing to start: unset ANTHROPIC_API_KEY / ANTHROPIC_AUTH_TOKEN (use RECEIPT_ANTHROPIC_API_KEY for the API switch)" >&2
  exit 1
fi

exec "$@"

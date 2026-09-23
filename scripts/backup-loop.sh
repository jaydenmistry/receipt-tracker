#!/bin/sh
# Entry point of the receipts-backup container: back up now if the last good
# backup is older than 20 hours (fresh stack, or the box was off overnight),
# then every night at BACKUP_AT (local time, default 03:15).
set -u
BACKUP_DIR="${BACKUP_DIR:-/backups}"
AT="${BACKUP_AT:-03:15}"
echo "[backup] nightly at $AT ($TZ) -> $BACKUP_DIR"

if [ -z "$(find "$BACKUP_DIR/.last-success" -mmin -1200 2>/dev/null)" ]; then
  sh /scripts/backup.sh || echo "[backup] run failed; next try tonight"
fi

while true; do
  now=$(date +%s)
  target=$(date -d "$(date +%Y-%m-%d) $AT" +%s)
  [ "$target" -le "$now" ] && target=$(( target + 86400 ))
  sleep $(( target - now ))
  sh /scripts/backup.sh || echo "[backup] run failed; next try tomorrow"
done

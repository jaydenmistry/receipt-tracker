#!/bin/sh
# Nightly backup, run by the receipts-backup container (postgres:17-alpine, so
# pg_dump always matches the server's major version).
#
#   /backups/db/receipts-<UTC stamp>.dump   custom-format pg_dump, checked readable
#   /backups/uploads/                        mirror of the receipt photos (add-only)
#   /backups/uploads-deleted/<date>/         photos the app deleted, kept 30 days
#   /backups/status.json                     read by the app's System page and alerts
#
# Database retention: every dump from the last 30 days, then the first dump of
# each month for a year, then the first dump of each year forever.
#
# Once a week (or when the last check is older than 7 days) the new dump is
# restored into a scratch database and its row counts are compared with the
# live ones, so a backup that can't actually be restored is noticed.
#
# Credentials come from PGHOST/PGUSER/PGPASSWORD/PGDATABASE in the environment,
# never from arguments (arguments show in `ps`).
set -u
# Backups hold everyone's receipts: readable only by this uid (and root/restic).
umask 077

BACKUP_DIR="${BACKUP_DIR:-/backups}"
UPLOADS_SRC="${UPLOADS_SRC:-/uploads}"
DB="${PGDATABASE:-receipts}"
DB_DIR="$BACKUP_DIR/db"
STATUS="$BACKUP_DIR/status.json"
mkdir -p "$DB_DIR" "$BACKUP_DIR/uploads" "$BACKUP_DIR/uploads-deleted"

log() { echo "[backup] $(date '+%Y-%m-%d %H:%M:%S') $*"; }
now_iso() { date -u +%Y-%m-%dT%H:%M:%SZ; }
json_str() { printf '%s' "$1" | tr '\n' ' ' | sed 's/\\/\\\\/g; s/"/\\"/g' | cut -c1-500; }
# Reads one field back out of the previous status file (flat JSON, one key per line).
prev() { [ -f "$STATUS" ] && sed -n "s/^  \"$1\": \"\{0,1\}\([^\"]*[^\",]\)\"\{0,1\},\{0,1\}$/\1/p" "$STATUS" | head -1; }

started="$(now_iso)"
ok=true
error=""
fail() { ok=false; error="$1"; log "ERROR: $1"; }

# ── database ─────────────────────────────────────────────────────────────
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
final="$DB_DIR/${DB}-${stamp}.dump"
partial="$DB_DIR/.partial-${DB}-${stamp}.dump"
dump_bytes=0
if pg_dump -Fc --no-owner --no-acl -f "$partial"; then
  if pg_restore --list "$partial" >/dev/null 2>&1; then
    mv "$partial" "$final"
    dump_bytes="$(stat -c %s "$final")"
    log "wrote $(basename "$final") ($dump_bytes bytes)"
  else
    rm -f "$partial"
    fail "dump was not readable by pg_restore"
  fi
else
  rm -f "$partial"
  fail "pg_dump failed"
fi

# Retention. Names sort chronologically, so this walks oldest first and keeps
# the first dump it meets in each month (or year).
now="$(date +%s)"
months=" "
years=" "
for f in $(ls -1 "$DB_DIR"/*.dump 2>/dev/null | sort); do
  age=$(( (now - $(stat -c %Y "$f")) / 86400 ))
  [ "$age" -le 30 ] && continue
  ym="$(basename "$f" | sed -E 's/^.*-([0-9]{6})[0-9]{2}T.*$/\1/')"
  y="$(echo "$ym" | cut -c1-4)"
  if [ "$age" -le 366 ]; then
    case "$months" in *" $ym "*) log "pruning $(basename "$f")"; rm -f "$f" ;; *) months="$months$ym " ;; esac
  else
    case "$years" in *" $y "*) log "pruning $(basename "$f")"; rm -f "$f" ;; *) years="$years$y " ;; esac
  fi
done
find "$DB_DIR" -name '.partial-*' -mtime +1 -exec rm -f {} + 2>/dev/null
dumps="$(ls -1 "$DB_DIR"/*.dump 2>/dev/null | wc -l | tr -d ' ')"

# ── photos ───────────────────────────────────────────────────────────────
# Stored photos never change once written, so copying only what is missing (-u;
# busybox -n would skip the whole tree once the folder exists; no -a, which
# would try to copy ownership) is a
# complete mirror. Anything the app deleted moves aside for 30 days first.
photos=0
if [ -d "$UPLOADS_SRC" ]; then
  if cp -Ru "$UPLOADS_SRC/." "$BACKUP_DIR/uploads/"; then
    today="$(date +%Y%m%d)"
    (cd "$BACKUP_DIR/uploads" && find . -type f) | while IFS= read -r f; do
      if [ ! -e "$UPLOADS_SRC/$f" ]; then
        dest="$BACKUP_DIR/uploads-deleted/$today/$(dirname "$f")"
        mkdir -p "$dest" && mv "$BACKUP_DIR/uploads/$f" "$dest/"
      fi
    done
    find "$BACKUP_DIR/uploads-deleted" -mindepth 1 -maxdepth 1 -type d -mtime +30 -exec rm -rf {} + 2>/dev/null
    find "$BACKUP_DIR/uploads" -type d -empty -mindepth 1 -delete 2>/dev/null
    photos="$(find "$BACKUP_DIR/uploads" -type f | wc -l | tr -d ' ')"
    expected="$(find "$UPLOADS_SRC" -type f | wc -l | tr -d ' ')"
    if [ "$photos" -lt "$expected" ]; then
      fail "only $photos of $expected photo files could be copied (does this container run as the app's user?)"
    else
      log "photos mirrored ($photos files)"
    fi
  else
    fail "copying photos failed"
  fi
else
  fail "photo folder $UPLOADS_SRC is not mounted"
fi

# ── weekly restore check ─────────────────────────────────────────────────
restore_at="$(prev lastRestoreCheckAt)"
restore_ok="$(prev lastRestoreCheckOk)"
restore_note="$(prev restoreCheckNote)"
due=true
if [ -n "$restore_at" ]; then
  last="$(date -d "$(echo "$restore_at" | sed 's/T/ /; s/Z$//')" +%s 2>/dev/null || echo 0)"
  [ $(( $(date -u +%s) - last )) -lt $(( 7 * 86400 - 3600 )) ] && due=false
fi
if [ "$due" = true ] && [ -f "$final" ]; then
  scratch="restore_check"
  count_sql='select (select count(*) from "user") || '"' '"' || (select count(*) from receipts) || '"' '"' || (select count(*) from receipt_files)'
  restore_at="$(now_iso)"
  psql -q -d postgres -c "drop database if exists $scratch" >/dev/null 2>&1
  if createdb "$scratch" && pg_restore --no-owner --no-acl --exit-on-error -d "$scratch" "$final" 2>/tmp/restore.err; then
    got="$(psql -At -d "$scratch" -c "$count_sql" 2>/dev/null)"
    live="$(psql -At -c "$count_sql" 2>/dev/null)"
    # The dump is minutes old, so the counts can only differ by what was added since.
    set -- $got; gu="${1:-0}"; gr="${2:-0}"; gf="${3:-0}"
    set -- $live; lu="${1:-0}"; lr="${2:-0}"; lf="${3:-0}"
    if [ -n "$got" ] && [ "$gu" -le "$lu" ] && [ "$gu" -ge $(( lu - 1 )) ] && [ "$gr" -le "$lr" ] && [ "$gr" -ge $(( lr - lr / 50 - 2 )) ] && [ "$gf" -ge $(( lf - lf / 50 - 2 )) ]; then
      restore_ok=true
      restore_note="restored $gu people, $gr receipts, $gf photos"
    else
      restore_ok=false
      restore_note="restored counts ($got) don't match live ($live)"
    fi
  else
    restore_ok=false
    restore_note="restore failed: $(head -c 300 /tmp/restore.err 2>/dev/null)"
  fi
  psql -q -d postgres -c "drop database if exists $scratch" >/dev/null 2>&1
  log "restore check: $restore_ok ($restore_note)"
fi

# ── status ───────────────────────────────────────────────────────────────
last_ok_at="$(prev lastSuccessAt)"
[ "$ok" = true ] && last_ok_at="$(now_iso)"
tmp="$STATUS.tmp"
cat > "$tmp" <<EOF
{
  "lastRunAt": "$started",
  "lastRunOk": $ok,
  "lastSuccessAt": "$(json_str "$last_ok_at")",
  "lastError": "$(json_str "$error")",
  "dumpBytes": $dump_bytes,
  "dumps": $dumps,
  "photos": $photos,
  "lastRestoreCheckAt": "$(json_str "$restore_at")",
  "lastRestoreCheckOk": ${restore_ok:-null},
  "restoreCheckNote": "$(json_str "$restore_note")"
}
EOF
chmod 644 "$tmp" && mv "$tmp" "$STATUS"
[ "$ok" = true ] && touch "$BACKUP_DIR/.last-success"
[ "$ok" = true ]

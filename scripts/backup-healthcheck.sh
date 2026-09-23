#!/bin/sh
# Healthy while a good backup is less than 26 hours old, so a broken backup
# shows up as `unhealthy` in `docker ps` long before anyone needs a restore.
[ -n "$(find "${BACKUP_DIR:-/backups}/.last-success" -mmin -1560 2>/dev/null)" ]

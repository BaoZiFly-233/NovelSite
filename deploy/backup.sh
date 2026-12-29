#!/bin/sh
set -eu
cd "${NOVELSITE_DIR:-/srv/novelsite}"
node server/scripts/backup.ts
node server/scripts/backup.ts --prune 14
if [ -n "${BACKUP_REMOTE:-}" ]; then
  BACKUP_SOURCE="${BACKUP_DIR:-$(dirname "${DB_FILE:-/srv/novelsite/server/data/novelsite.db}")/backups}"
  rclone copy "$BACKUP_SOURCE" "$BACKUP_REMOTE"
fi

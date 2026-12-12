#!/bin/sh
set -eu
cd "${NOVELSITE_DIR:-/srv/novelsite}"
node server/scripts/backup.ts
node server/scripts/backup.ts --prune 14
if [ -n "${BACKUP_REMOTE:-}" ]; then
  rclone copy "${BACKUP_DIR:-/srv/novelsite/server/data/backups}" "$BACKUP_REMOTE"
fi

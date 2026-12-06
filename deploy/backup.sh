#!/usr/bin/env bash
set -euo pipefail

DB=/opt/web-terminal/data/hosts.db
DEST=/var/backups/web-terminal
KEEP_DAYS=14
STAMP=$(date -u +%Y%m%dT%H%M%SZ)

mkdir -p "$DEST"
sqlite3 "$DB" ".backup '$DEST/hosts-$STAMP.db'"
gzip -9 "$DEST/hosts-$STAMP.db"
find "$DEST" -name 'hosts-*.db.gz' -mtime +"$KEEP_DAYS" -delete
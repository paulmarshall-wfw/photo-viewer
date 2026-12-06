#!/bin/bash
set -euo pipefail
base=/srv/apps/photo-viewer
set -a
source "$base/shared/config/native.env"
set +a
destination="$base/shared/backups/$(date -u +%Y%m%dT%H%M%SZ)"
exec /usr/bin/flock -n "$base/shared/service.lock" "$base/runtime/node-v24.22.2-linux-x64/bin/node" "$base/current/scripts/native/backup.mjs" "$destination"

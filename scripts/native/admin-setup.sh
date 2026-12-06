#!/bin/bash
# Reviewed first-stage host setup. Does not configure a NAS, start the app,
# create a database, enable Docker, or change Tailscale routes/grants.
set -euo pipefail
[[ $EUID -eq 0 ]] || { echo 'Run this administrator setup with sudo.' >&2; exit 1; }
base=/srv/apps/photo-viewer
[[ -x "$base/runtime/node-v24.22.2-linux-x64/bin/node" && -f "$base/current/scripts/native/run.mjs" && -f "$base/shared/config/native.env" ]] || { echo 'The application and its runtime must be staged first.' >&2; exit 1; }
if systemctl is-active --quiet photo-viewer.service; then
  echo 'Photo Viewer is already running. Stop and review it before changing its service.' >&2
  exit 1
fi
apt-get update
DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends cifs-utils imagemagick perl python3 make g++
install -d -m 0755 /mnt/photo-viewer-library
cat > /etc/systemd/system/photo-viewer.service <<'UNIT'
[Unit]
Description=Photo Viewer native server (waiting for verified NAS activation)
Wants=network-online.target
After=network-online.target
RequiresMountsFor=/mnt/photo-viewer-library
ConditionPathIsMountPoint=/mnt/photo-viewer-library
ConditionPathExists=/srv/apps/photo-viewer/shared/config/activation-approved

[Service]
Type=simple
User=paul
Group=paul
WorkingDirectory=/srv/apps/photo-viewer/current
EnvironmentFile=/srv/apps/photo-viewer/shared/config/native.env
ExecStart=/usr/bin/flock -n /srv/apps/photo-viewer/shared/service.lock /srv/apps/photo-viewer/runtime/node-v24.22.2-linux-x64/bin/node /srv/apps/photo-viewer/current/scripts/native/run.mjs
Restart=on-failure
RestartSec=10
TimeoutStopSec=30
KillMode=control-group
UMask=0077
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=read-only
ReadWritePaths=/srv/apps/photo-viewer/shared
ReadOnlyPaths=-/mnt/photo-viewer-library
StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl disable photo-viewer.service
systemd-analyze verify /etc/systemd/system/photo-viewer.service
systemctl show photo-viewer.service -p LoadState -p ActiveState -p UnitFileState
echo 'Photo Viewer service installed, disabled and stopped. NAS configuration and activation remain pending.'

#!/bin/bash
set -euo pipefail
base=/srv/apps/photo-viewer
export PATH="$base/runtime/node-v24.22.2-linux-x64/bin:/usr/bin:/bin"
cd "$base/current"
[[ $(uname -m) == x86_64 ]] || { echo 'This native package targets Linux x86-64.' >&2; exit 1; }
command -v make >/dev/null || { echo 'Run the reviewed admin-setup.sh first; native build prerequisites are missing.' >&2; exit 1; }
command -v g++ >/dev/null || { echo 'Run the reviewed admin-setup.sh first; the C++ compiler is missing.' >&2; exit 1; }
image_runtime="$base/runtime/sharp-0.35.6-vips-8.18.8-x64-v1"
[[ -f "$image_runtime/manifest.json" ]] || { echo "Stage the matching CPU-baseline image bundle at $image_runtime first." >&2; exit 1; }
npm ci --include=dev --no-audit --no-fund
node scripts/native/install-image-runtime.mjs "$image_runtime"
export LD_LIBRARY_PATH="$image_runtime/lib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
npm run build
node scripts/test-native.mjs
node scripts/test-library-relocation.mjs
node scripts/test-accounts.mjs
bash -n scripts/native/admin-setup.sh scripts/native/backup.sh
npm prune --omit=dev --no-audit --no-fund
node scripts/native/verify-install.mjs
echo 'Native Photo Viewer build and synthetic verification passed. The production service was not started.'

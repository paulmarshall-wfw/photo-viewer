# Photo library location and safe relocation

## Current product requirements

- Source: Paul's direction in this chat, 9 November 2026. Scope: Photo Viewer Settings and storage relocation.
- Settings must show the library parent/root location and provide a safe relocation flow that preserves comments, tags and album memberships.
- Superseded for Ubuntu on 10 November 2026 by Paul's approved [native fresh-install plan](plans/ubuntu-native-installation.md). Mac remains Docker 1.0.5; Ubuntu is a fresh native Node service with a new database, read-only NAS and local annotations. The earlier Docker-on-both-hosts rule is historical, not current Ubuntu guidance.
- Moving the same collection must retain photo and folder IDs, captions, titles, comments, people tags, reactions, follows, activity, notifications, album photo/folder memberships and exclusions. Switching to an unrelated collection is outside this flow.

## Prepare, move, verify, confirm

1. Open Settings → Photo Library as an administrator. Select **Relocate Library** while the original drive/share is connected. Wait until preparation finishes. It checks the current indexed files, hashes their contents with SHA-256 (including existing `.xmp` and `.story.md` sidecars), and creates a consistent database backup.
2. Editing, indexing and destructive index clears pause while relocation is pending. Read-only browsing and authentication remain available. The pending record survives container recreation because it lives in the persistent data folder.
3. Copy the whole collection to the new drive/NAS, preserving relative paths, filenames and sidecars. This flow verifies files; it does not copy or delete source photos. Retain the original until the new location has been accepted.
4. Stop Photo Viewer through AppLauncher on the Mac, or stop its Compose service on Ubuntu. Change `LIBRARY_PATH` in `config/applauncher.env` on the Mac, or the deployment `.env` on Ubuntu. Keep the same persistent data volume. Recreate/start the container through AppLauncher or Compose so the new host folder is mounted at `/library`. A plain `docker restart` does not change bind mounts.
5. Return to Settings. The **Library folder inside the container** normally stays `/library`. If Docker mounts a parent folder, enter the collection's subfolder, for example `/library/Family`. The host folder is shown separately; a host path is not a valid container path.
6. Select **Verify Location**. Every indexed original and existing sidecar must be present at the same relative path and match its saved content hash. Indexed and album-linked folders must also exist. Extra files are allowed and can be indexed later. Missing, unreadable, altered or escaping symlink targets block the switch without deleting records.
7. Select **Confirm Location**. Confirmation rechecks the files before changing only the stored root path. All existing IDs, annotations, memberships and caches remain. There is no automatic re-index or index clear.

**Cancel Relocation** verifies the original location before allowing edits again. If the host mount has already changed, reconnect the original collection first. A failed verification retains both the old configuration and pending record so you can repair the copy and retry.

## Ubuntu with Tony's QNAP

Mount the QNAP share on Ubuntu first, using a persistent SMB or NFS mount and read-only access for Photo Viewer. Set `LIBRARY_PATH` to that Ubuntu folder. Docker then maps it read-only to `/library`; the app uses the same workflow as on the Mac.

Make container startup depend on the NAS mount being available. Compose's `create_host_path: false` prevents silently creating a nonexistent host directory, but cannot detect an existing, empty mountpoint after a NAS disconnect. Check the actual network mount before startup. The relocation workflow prevents indexing during the move; it is not a general NAS outage monitor.

When moving between machines, stop the original container after preparation and copy the **entire persistent data folder** along with the collection. Preserve `SESSION_SECRET` securely and use the intended image version. Start only one writable instance against that data. Do not create a fresh database if you intend to keep the existing annotations. `/library` stays stable across both Docker hosts.

## Recovery and limits

The pending manifest is `library-relocation.json` under the app data directory. Database backups are under `backups/library-before-relocation-<id>.db`, with owner-only file permissions. They contain private application data and remain after completion for manual recovery; no automatic retention/deletion is introduced.

For recovery, stop the app, preserve the current data directory, then restore the selected database backup with the matching original library mount. Ensure old SQLite WAL/SHM files from the replaced database cannot be replayed. Keep the pending manifest until the original collection can be verified through Cancel, or restore the entire matching pre-move data snapshot. Recovery is an operator action, not an automatic destructive rollback.

Preparation requires the original indexed files to be available. Full byte verification reads all indexed originals and existing sidecars, so large libraries/NAS transfers can take time. Keep other tools from changing those files while preparing and verifying. The operation does not track unindexed photos or relocate renamed/rearranged files. No database schema change or persistence migration is needed.

## Verification

`npm run build` then `node scripts/test-library-relocation.mjs` checks authorization, backup integrity, restart persistence, mutation guards, content checks (including same-size changes), sidecar checks, mount boundary, final recheck, cancellation, same-path remount and unchanged annotation/membership records using synthetic temporary data.

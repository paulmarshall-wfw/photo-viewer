import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { config } from '../config.js';
import { getSqlite } from '../db/connection.js';
import { getPhotosPath, setConfig } from './service.js';
import { assertLibraryReady } from '../library-readiness.js';

interface FileCheck { path: string; size: number; sha256: string }
interface Relocation {
  version: 1;
  id: string;
  source: string;
  preparedAt: string;
  backup: string;
  photoCount: number;
  folders: string[];
  files: FileCheck[];
}

const statePath = () => path.join(config.dataDir, 'library-relocation.json');
let busy = false;

export function isRelocationLocked(): boolean {
  return busy || fs.existsSync(statePath());
}

function readState(): Relocation | null {
  if (!fs.existsSync(statePath())) return null;
  const state = JSON.parse(fs.readFileSync(statePath(), 'utf8')) as Relocation;
  if (state.version !== 1 || !state.id || !Array.isArray(state.files) || !Array.isArray(state.folders)) {
    throw new Error('The saved relocation record is unreadable. Restore it from backup before changing the library.');
  }
  return state;
}

function inside(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

function readableRoot(value: string): string {
  if (typeof value !== 'string' || !path.isAbsolute(value)) throw new Error('Enter an absolute folder path visible to Photo Viewer.');
  let root: string;
  try {
    root = fs.realpathSync(value);
    if (!fs.statSync(root).isDirectory()) throw new Error('Not a directory');
    fs.accessSync(root, fs.constants.R_OK | fs.constants.X_OK);
  } catch {
    throw new Error(config.runtime === 'container' ? 'The library folder is missing or unreadable. Check the drive or NAS connection and the Docker folder mapping, then retry.' : 'The library folder is missing or unreadable. Check the drive or NAS mount and retry.');
  }
  // A web admin can choose a subfolder of the read-only mount, never server data or arbitrary host folders.
  if (config.setupLibraryPath && !inside(fs.realpathSync(config.setupLibraryPath), root)) {
    throw new Error(config.runtime === 'container' ? 'Choose a folder inside /library. Change LIBRARY_PATH on the Docker host to mount a different folder.' : 'Choose a folder inside the configured library mount. An administrator must configure a different drive or NAS mount on the server.');
  }
  return root;
}

function resolveFile(root: string, relative: string): string {
  if (path.isAbsolute(relative) || !inside(root, path.resolve(root, relative))) throw new Error('A library record has an invalid relative path.');
  const resolved = fs.realpathSync(path.resolve(root, relative));
  if (!inside(root, resolved)) throw new Error('A library file points outside the selected folder.');
  return resolved;
}

async function fingerprint(root: string, relative: string): Promise<FileCheck> {
  const file = resolveFile(root, relative);
  const before = fs.statSync(file);
  if (!before.isFile()) throw new Error('An expected photo or sidecar is not a regular file.');
  const hash = createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  const after = fs.statSync(file);
  if (before.size !== after.size || before.mtimeMs !== after.mtimeMs || before.ino !== after.ino) {
    throw new Error('A library file changed during verification. Stop other photo edits and retry.');
  }
  return { path: relative, size: after.size, sha256: hash.digest('hex') };
}

export function libraryLocation() {
  const state = readState();
  let available = false;
  try { if (getPhotosPath()) { readableRoot(getPhotosPath()!); assertLibraryReady(getPhotosPath()); } available = !!getPhotosPath(); } catch { /* report unavailable */ }
  return {
    photosPath: getPhotosPath(),
    hostPath: process.env.PHOTO_LIBRARY_HOST_PATH || null,
    mountPath: config.setupLibraryPath,
    runtime: config.runtime,
    annotationStorage: config.annotationStorage,
    available,
    busy,
    relocation: state ? { id: state.id, preparedAt: state.preparedAt, photoCount: state.photoCount, fileCount: state.files.length, backup: state.backup } : null,
  };
}

export async function prepareRelocation() {
  if (isRelocationLocked()) throw new Error('A relocation is already in progress.');
  busy = true;
  try {
    const source = readableRoot(getPhotosPath() || '');
    assertLibraryReady(source);
    const sqlite = getSqlite();
    const photos = sqlite.prepare('SELECT file_path AS path, file_size AS size FROM photos ORDER BY file_path').all() as { path: string; size: number }[];
    const folders = (sqlite.prepare('SELECT path FROM folders UNION SELECT folder_path AS path FROM album_folders').all() as { path: string }[]).map(row => row.path);
    const files: FileCheck[] = [];
    for (const folder of folders) {
      if (!fs.statSync(resolveFile(source, folder)).isDirectory()) throw new Error('An indexed folder is missing from the current library. Reconnect the original library and retry.');
    }
    for (const photo of photos) {
      const file = await fingerprint(source, photo.path);
      if (file.size !== photo.size) throw new Error('An indexed photo has changed size. Reconcile the current library before preparing a move.');
      files.push(file);
      for (const suffix of ['.xmp', '.story.md']) {
        if (fs.existsSync(path.join(source, photo.path + suffix))) files.push(await fingerprint(source, photo.path + suffix));
      }
    }
    const id = randomUUID();
    const backup = `backups/library-before-relocation-${id}.db`;
    fs.mkdirSync(path.join(config.dataDir, 'backups'), { recursive: true, mode: 0o700 });
    await sqlite.backup(path.join(config.dataDir, backup));
    fs.chmodSync(path.join(config.dataDir, backup), 0o600);
    if (fs.existsSync(path.join(config.dataDir, 'annotations'))) {
      fs.cpSync(path.join(config.dataDir, 'annotations'), path.join(config.dataDir, `${backup}.annotations`), { recursive: true });
    }
    const state: Relocation = { version: 1, id, source: getPhotosPath()!, preparedAt: new Date().toISOString(), backup, photoCount: photos.length, folders, files };
    fs.writeFileSync(`${statePath()}.tmp`, JSON.stringify(state), { mode: 0o600 });
    fs.renameSync(`${statePath()}.tmp`, statePath());
    return libraryLocation();
  } finally { busy = false; }
}

async function checkDestination(state: Relocation, destination: string) {
  const root = readableRoot(destination);
  assertLibraryReady(root);
  let missing = 0;
  let changed = 0;
  for (const folder of state.folders) {
    try { if (!fs.statSync(resolveFile(root, folder)).isDirectory()) missing++; } catch { missing++; }
  }
  for (const file of state.files) {
    try {
      const actual = await fingerprint(root, file.path);
      if (actual.size !== file.size || actual.sha256 !== file.sha256) changed++;
    } catch { missing++; }
  }
  if (missing || changed) throw new Error(`Library verification failed: ${missing} missing or unreadable item(s), ${changed} changed file(s). Copy the complete original folder structure and retry. Nothing was switched or removed.`);
  return root;
}

export async function verifyRelocation(destination: string, complete = false, cancel = false) {
  if (busy) throw new Error('Library verification is already running.');
  const state = readState();
  if (!state) throw new Error('Prepare the relocation before verifying a location.');
  busy = true;
  try {
    const target = cancel ? state.source : destination;
    await checkDestination(state, target);
    if (complete || cancel) {
      // Keep every ID, annotation, membership, exclusion and cache. No re-index or data clear.
      // The persistent pending record remains until the database update has succeeded.
      getSqlite().transaction(() => setConfig('photos_path', target))();
      fs.unlinkSync(statePath());
    }
    return { success: true, photosPath: target, photoCount: state.photoCount, fileCount: state.files.length, backup: state.backup };
  } finally { busy = false; }
}

#!/usr/bin/env node
// Invoke through backup.sh, which shares the service's exclusive lock.
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import Database from 'better-sqlite3';
import { config } from '../../server/dist/config.js';

if (!fs.existsSync(config.dbPath)) throw new Error('There is no application database to back up.');
const destination = process.argv[2];
if (!destination || fs.existsSync(destination)) throw new Error('Supply a new, empty backup directory path.');
const staging = `${path.resolve(destination)}.pending-${randomUUID()}`;
fs.mkdirSync(staging, { recursive: true, mode: 0o700 });
try {
  const db = new Database(config.dbPath, { readonly: true, fileMustExist: true });
  try { await db.backup(path.join(staging, 'photo-viewer.db')); } finally { db.close(); }
  fs.chmodSync(path.join(staging, 'photo-viewer.db'), 0o600);
  const annotations = path.join(config.dataDir, 'annotations');
  if (fs.existsSync(annotations)) fs.cpSync(annotations, path.join(staging, 'annotations'), { recursive: true });
  const files = {};
  function walk(directory) {
    for (const item of fs.readdirSync(directory, { withFileTypes: true })) {
      const file = path.join(directory, item.name);
      if (item.isDirectory()) walk(file);
      else if (item.isFile()) {
        fs.chmodSync(file, 0o600);
        files[path.relative(staging, file)] = createHash('sha256').update(fs.readFileSync(file)).digest('hex');
      } else throw new Error('Backup encountered an unexpected non-regular file.');
    }
  }
  walk(staging);
  fs.writeFileSync(path.join(staging, 'manifest.json'), JSON.stringify({ version: 1, createdAt: new Date().toISOString(), files }, null, 2), { mode: 0o600 });
  fs.renameSync(staging, path.resolve(destination));
  console.log('Application database and local annotations backed up.');
} catch (error) {
  fs.rmSync(staging, { recursive: true, force: true });
  throw error;
}

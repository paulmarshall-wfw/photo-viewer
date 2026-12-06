#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import Database from 'better-sqlite3';

const directory = path.resolve(process.argv[2] || '');
const manifest = JSON.parse(fs.readFileSync(path.join(directory, 'manifest.json'), 'utf8'));
if (manifest.version !== 1 || !manifest.files?.['photo-viewer.db']) throw new Error('Invalid backup manifest.');
for (const [relative, expected] of Object.entries(manifest.files)) {
  const file = path.resolve(directory, relative);
  if (!file.startsWith(`${directory}${path.sep}`)) throw new Error('Invalid backup path.');
  if (createHash('sha256').update(fs.readFileSync(file)).digest('hex') !== expected) throw new Error('Backup checksum verification failed.');
}
const db = new Database(path.join(directory, 'photo-viewer.db'), { readonly: true, fileMustExist: true });
try {
  if (db.pragma('quick_check', { simple: true }) !== 'ok' || db.pragma('foreign_key_check').length) throw new Error('Backup database integrity check failed.');
} finally { db.close(); }
console.log('Backup checksums and database integrity verified.');

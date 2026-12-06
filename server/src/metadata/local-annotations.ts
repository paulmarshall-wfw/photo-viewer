import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { config } from '../config.js';
import type { XmpMetadata } from './xmp.js';

export function annotationBase(photoId: string): string {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(photoId)) throw new Error('Invalid photo identifier for local annotations.');
  return path.join(config.dataDir, 'annotations', photoId);
}

export function atomicWrite(file: string, content: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    const fd = fs.openSync(temporary, 'wx', 0o600);
    try { fs.writeFileSync(fd, content, 'utf8'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.renameSync(temporary, file);
  } finally { if (fs.existsSync(temporary)) fs.unlinkSync(temporary); }
}

export function readLocalMetadata(photoId: string): Partial<XmpMetadata> {
  const file = `${annotationBase(photoId)}.json`;
  if (!fs.existsSync(file)) return {};
  const record = JSON.parse(fs.readFileSync(file, 'utf8'));
  const keys = ['title', 'caption', 'dateTaken', 'titleEditedBy', 'titleEditedAt', 'captionEditedBy', 'captionEditedAt', 'dateEditedBy', 'dateEditedAt'];
  if (record.version !== 1 || !record.metadata || typeof record.metadata !== 'object' || Array.isArray(record.metadata) ||
      Object.entries(record.metadata).some(([key, value]) => !keys.includes(key) || typeof value !== 'string')) {
    throw new Error('Local annotations could not be read. Restore their backup before editing or indexing.');
  }
  return record.metadata;
}

export function writeLocalMetadata(photoId: string, field: 'title' | 'caption' | 'dateTaken', value: string, author: string): void {
  if (typeof value !== 'string') throw new Error('Metadata must be text.');
  const prefix = field === 'dateTaken' ? 'date' : field;
  const metadata = { ...readLocalMetadata(photoId), [field]: value, [`${prefix}EditedBy`]: author, [`${prefix}EditedAt`]: new Date().toISOString() };
  atomicWrite(`${annotationBase(photoId)}.json`, JSON.stringify({ version: 1, metadata }));
}

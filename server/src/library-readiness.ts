import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

export function assertLibraryReady(root: string | null = config.setupLibraryPath): void {
  if (!root) throw new Error('The photo library is not configured.');
  try {
    if (!fs.statSync(root).isDirectory()) throw new Error('Not a directory');
    fs.accessSync(root, fs.constants.R_OK | fs.constants.X_OK);
    if (config.libraryExpectedId) {
      const marker = fs.readFileSync(path.join(config.setupLibraryPath || root, '.photo-viewer-library-id'), 'utf8').trim();
      if (marker !== config.libraryExpectedId) throw new Error('Incorrect library identity');
    }
  } catch {
    throw new Error('The expected photo library is unavailable or its identity does not match. Reconnect the correct drive or NAS before indexing.');
  }
}

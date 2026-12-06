import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config.js';
import { extractEmbeddedPreview } from './raw-processor.js';
import {
  generatePreview, generatePreviewFromBuffer, generatePreviewFromPsd,
  generateThumbnail, generateThumbnailFromBuffer, generateThumbnailFromPsd,
} from './preview-generator.js';

export type ImageWork = {
  root: string;
  filePath: string;
  fileModifiedAt: string;
  fileSize: number;
  format: string;
  kind: 'thumbnail' | 'preview';
  temporaryId: string;
};

async function verifyLibrary(root: string) {
  if (!(await fs.stat(root)).isDirectory()) throw new Error('Library unavailable');
  if (config.libraryExpectedId) {
    const marker = path.join(config.setupLibraryPath || root, '.photo-viewer-library-id');
    if ((await fs.readFile(marker, 'utf8')).trim() !== config.libraryExpectedId) {
      throw new Error('Wrong library');
    }
  }
}

async function generate(work: ImageWork) {
  const source = path.resolve(work.root, work.filePath);
  const relative = path.relative(work.root, source);
  if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error('Invalid source path');
  }
  async function verifySource() {
    const stat = await fs.stat(source);
    if (!stat.isFile() || stat.size !== work.fileSize || stat.mtime.toISOString() !== work.fileModifiedAt) {
      throw new Error('Indexed source changed');
    }
  }
  await verifyLibrary(work.root);
  await verifySource();
  const thumbnail = work.kind === 'thumbnail';
  if (work.format === 'psd') {
    await (thumbnail ? generateThumbnailFromPsd : generatePreviewFromPsd)(source, work.temporaryId);
  } else {
    const embedded = work.format === 'raw' && !/\.dng$/i.test(source)
      ? await extractEmbeddedPreview(source)
      : null;
    if (embedded) {
      await (thumbnail ? generateThumbnailFromBuffer : generatePreviewFromBuffer)(embedded, work.temporaryId);
    } else {
      await (thumbnail ? generateThumbnail : generatePreview)(source, work.temporaryId);
    }
  }
  await verifySource();
}

const [mode, input] = process.argv.slice(2);
try {
  if (mode === 'probe') await verifyLibrary(input);
  else await generate(JSON.parse(input) as ImageWork);
} catch {
  process.exitCode = 1;
}

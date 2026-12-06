import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const config = {
  port: parseInt(process.env.PORT || '3000', 10),
  host: process.env.HOST || '0.0.0.0',
  dataDir: process.env.DATA_DIR || path.resolve(__dirname, '../data'),
  clientDist: process.env.CLIENT_DIST_DIR || path.resolve(__dirname, '../../client/dist'),
  runtime: process.env.PHOTO_VIEWER_RUNTIME === 'container' || process.env.PHOTO_LIBRARY_HOST_PATH ? 'container' : 'native',
  annotationStorage: process.env.ANNOTATION_STORAGE === 'local' ? 'local' : 'sidecar',
  libraryExpectedId: process.env.LIBRARY_EXPECTED_ID || '',
  sessionSecret: process.env.SESSION_SECRET || 'photo-viewer-default-secret-change-me-in-production!!',
  secureSessionCookie: process.env.PHOTO_VIEWER_SECURE_SESSION_COOKIE === 'true',
  // When set (typically by a launcher that already bind-mounts the host
  // photo folder), Setup hides the folder picker and uses this path.
  setupLibraryPath: process.env.SETUP_LIBRARY_PATH || null,
  get dbPath() {
    return path.join(this.dataDir, 'photo-viewer.db');
  },
  get cacheDir() {
    return path.join(this.dataDir, 'cache');
  },
  get previewsDir() {
    return path.join(this.cacheDir, 'previews');
  },
  get thumbnailsDir() {
    return path.join(this.cacheDir, 'thumbnails');
  },
};

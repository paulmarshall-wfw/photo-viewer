#!/usr/bin/env node
import { config } from '../../server/dist/config.js';
import { assertLibraryReady } from '../../server/dist/library-readiness.js';

if (config.runtime !== 'native' || config.annotationStorage !== 'local') {
  throw new Error('Native startup requires PHOTO_VIEWER_RUNTIME=native and ANNOTATION_STORAGE=local.');
}
if (!config.libraryExpectedId || config.libraryExpectedId.startsWith('UNCONFIGURED')) {
  throw new Error('Configure the confirmed NAS library identity before starting Photo Viewer.');
}
assertLibraryReady();
await import('../../server/dist/index.js');

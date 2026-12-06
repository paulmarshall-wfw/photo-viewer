import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { buildApp } from './app.js';
import { runMigrations } from './db/migrate.js';
import { startThumbnailJobs } from './images/thumbnail-jobs.js';
import { getDb } from './db/connection.js';

async function start() {
  // Ensure data directories exist
  fs.mkdirSync(config.dataDir, { recursive: true });
  fs.mkdirSync(config.previewsDir, { recursive: true });
  fs.mkdirSync(config.thumbnailsDir, { recursive: true });

  for (const directory of [config.thumbnailsDir, config.previewsDir]) {
    for (const name of fs.readdirSync(directory)) {
      if (name.startsWith('.pending-')) fs.rmSync(path.join(directory, name), { force: true });
    }
  }

  // Initialize database and run migrations
  getDb();
  runMigrations();
  console.log('Database initialized');

  // Build and start server
  const app = await buildApp();

  const stopThumbnailJobs = startThumbnailJobs(error => app.log.error(error, 'Thumbnail job checkpoint failed'));
  app.addHook('onClose', stopThumbnailJobs);
  await app.listen({ port: config.port, host: config.host });
  console.log(`Photo Viewer server running on http://localhost:${config.port}`);
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

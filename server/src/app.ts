import fs from 'node:fs';
import path from 'node:path';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import { config } from './config.js';
import { authPlugin } from './auth/plugin.js';
import { authRoutes } from './auth/routes.js';
import { adminRoutes } from './admin/routes.js';
import { photoRoutes } from './photos/routes.js';
import { thumbnailRoutes } from './images/thumbnail-routes.js';
import { imageRoutes } from './images/routes.js';
import { metadataRoutes } from './metadata/routes.js';
import { activityRoutes } from './activity/routes.js';
import { searchRoutes } from './search/routes.js';
import { reactionsRoutes } from './reactions/routes.js';
import { commentsRoutes } from './comments/routes.js';
import { tagsRoutes } from './tags/routes.js';
import { followsRoutes } from './follows/routes.js';
import { notificationsRoutes } from './notifications/routes.js';
import { onThisDayRoutes } from './on-this-day/routes.js';
import { albumRoutes } from './albums/routes.js';
import { isRelocationLocked } from './admin/library-relocation.js';
import { assertLibraryReady } from './library-readiness.js';
import { getPhotosPath } from './admin/service.js';

export async function buildApp() {
  const app = Fastify({
    logger: true,
  });

  await app.register(cors, {
    origin: true,
    credentials: true,
  });

  await app.register(cookie);

  // Auth middleware
  await app.register(authPlugin);

  app.addHook('preHandler', async (request, reply) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method) && request.url.startsWith('/api/') &&
        !request.url.startsWith('/api/auth/') && !request.url.startsWith('/api/admin/library/') && isRelocationLocked()) {
      return reply.code(409).send({ error: 'Library relocation is in progress. Complete or cancel it in Settings before editing or indexing.' });
    }
    if (config.libraryExpectedId && !['GET', 'HEAD', 'OPTIONS'].includes(request.method) && request.url.startsWith('/api/photos/')) {
      try { assertLibraryReady(getPhotosPath() || config.setupLibraryPath); }
      catch { return reply.code(503).send({ error: 'The expected photo library is unavailable. Reconnect it before editing photo metadata or stories.' }); }
    }
  });

  // API routes
  await app.register(authRoutes);
  await app.register(adminRoutes);
  await app.register(photoRoutes);
  await app.register(imageRoutes);
  await app.register(thumbnailRoutes);
  await app.register(metadataRoutes);
  await app.register(activityRoutes);
  await app.register(searchRoutes);
  await app.register(reactionsRoutes);
  await app.register(commentsRoutes);
  await app.register(tagsRoutes);
  await app.register(followsRoutes);
  await app.register(notificationsRoutes);
  await app.register(onThisDayRoutes);
  await app.register(albumRoutes);

  // Health check
  app.get('/api/health', async () => {
    return { status: 'ok', timestamp: new Date().toISOString() };
  });

  app.get('/api/ready', async (_request, reply) => {
    try {
      assertLibraryReady(getPhotosPath() || config.setupLibraryPath);
      return { status: 'ready', libraryReady: true };
    } catch {
      return reply.code(503).send({ status: 'not_ready', libraryReady: false, error: 'The expected photo library is unavailable.' });
    }
  });

  // Serve client in production
  const clientDist = config.clientDist;
  if (fs.existsSync(clientDist)) {
    await app.register(fastifyStatic, {
      root: clientDist,
      prefix: '/',
    });

    // SPA fallback — serve index.html for all non-API routes
    app.setNotFoundHandler(async (request, reply) => {
      if (request.url.startsWith('/api/')) {
        return reply.code(404).send({ error: 'Not found' });
      }
      return reply.sendFile('index.html');
    });
  } else {
    app.setNotFoundHandler(async (request, reply) => {
      if (request.url.startsWith('/api/')) {
        return reply.code(404).send({ error: 'Not found' });
      }
      return reply.code(200).send('Client not built. Run: npm run build --workspace=client');
    });
  }

  return app;
}

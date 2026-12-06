import fs from 'node:fs';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { getDb } from '../db/connection.js';
import { photos } from '../db/schema.js';
import { getPhotosPath } from '../admin/service.js';
import { imagePath, ImageUnavailable, isImageCached, requestImage } from './scheduler.js';
import type { FastifyReply } from 'fastify';

function setCacheHeaders(reply: FastifyReply, filePath: string) {
  reply.header('Cache-Control', 'public, max-age=86400');
  try {
    const stat = fs.statSync(filePath);
    reply.header('ETag', `"${stat.mtimeMs.toString(36)}-${stat.size.toString(36)}"`);
  } catch {
    // ignore stat errors
  }
}

export async function imageRoutes(app: FastifyInstance) {
  for (const kind of ['thumbnail', 'preview'] as const) {
    app.get<{ Params: { id: string } }>(`/api/photos/:id/${kind}`, async (request, reply) => {
      const photo = getDb().select().from(photos).where(eq(photos.id, request.params.id)).get();
      if (!photo) return reply.code(404).send({ error: 'Photo not found' });
      if (!isImageCached(photo, kind)) {
        const controller = new AbortController();
        const abort = () => controller.abort();
        reply.raw.once('close', abort);
        try {
          await requestImage(photo, kind, { interactive: true, signal: controller.signal });
        } catch (error) {
          if (controller.signal.aborted) return reply;
          if (error instanceof ImageUnavailable) {
            return reply.header('Retry-After', '3').code(503).send({ error: error.message });
          }
          request.log.error(error, `Failed to generate ${kind}`);
          return reply.code(500).send({ error: `Failed to generate ${kind}` });
        } finally {
          reply.raw.off('close', abort);
        }
      }
      const file = imagePath(kind, photo.id);
      setCacheHeaders(reply, file);
      return reply.type('image/jpeg').send(fs.createReadStream(file));
    });
  }

  // Download original
  app.get<{ Params: { id: string } }>('/api/photos/:id/original', async (request, reply) => {
    const db = getDb();
    const photo = db.select().from(photos).where(eq(photos.id, request.params.id)).get();
    if (!photo) return reply.code(404).send({ error: 'Photo not found' });

    const photosPath = getPhotosPath();
    if (!photosPath) return reply.code(500).send({ error: 'Photos path not configured' });

    const absolutePath = path.join(photosPath, photo.filePath);
    if (!fs.existsSync(absolutePath)) {
      return reply.code(404).send({ error: 'File not found on disk' });
    }

    reply.header('Content-Disposition', `attachment; filename="${photo.filename}"`);
    reply.header('Content-Type', 'application/octet-stream');
    return reply.send(fs.createReadStream(absolutePath));
  });
}

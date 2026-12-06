import type { FastifyInstance } from 'fastify';
import type { ThumbnailJobAction } from '@photo-viewer/shared';
import { changeThumbnailJob, thumbnailStatus, ThumbnailJobError } from './thumbnail-jobs.js';

export async function thumbnailRoutes(app: FastifyInstance) {
  app.get<{ Querystring: { folder?: string } }>('/api/thumbnail-jobs', async (request, reply) => {
    const scope = request.query.folder ?? null;
    if (scope === null && request.user?.role !== 'admin') {
      return reply.code(403).send({ error: 'Admin access required.' });
    }
    return { job: thumbnailStatus(scope) };
  });

  app.post<{ Body: { folder?: string; action: ThumbnailJobAction } }>('/api/thumbnail-jobs', {
    schema: {
      body: {
        type: 'object',
        required: ['action'],
        properties: {
          action: { type: 'string', enum: ['start', 'pause', 'resume', 'retry'] },
          folder: { type: 'string' },
        },
      },
    },
  }, async (request, reply) => {
    const { action, folder } = request.body;
    const scope = folder ?? null;
    if ((scope === null || action !== 'start') && request.user?.role !== 'admin') {
      return reply.code(403).send({ error: 'Admin access required.' });
    }
    try {
      return { job: changeThumbnailJob(scope, request.user!.id, action) };
    } catch (error) {
      if (error instanceof ThumbnailJobError) return reply.code(error.statusCode).send({ error: error.message });
      request.log.error(error, 'Thumbnail job checkpoint failed');
      return reply.code(507).send({ error: 'Thumbnail progress could not be saved. Check local app storage.' });
    }
  });
}

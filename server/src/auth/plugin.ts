import fp from 'fastify-plugin';
import type { FastifyInstance } from 'fastify';
import { SESSION_COOKIE_NAME } from '@photo-viewer/shared';
import { validateSession } from './service.js';
import type { users } from '../db/schema.js';

declare module 'fastify' {
  interface FastifyRequest {
    user?: typeof users.$inferSelect;
  }
}

const publicRoutes = new Set([
  'GET /api/health', 'HEAD /api/health', 'GET /api/ready', 'HEAD /api/ready',
  'GET /api/setup/status', 'POST /api/setup', 'POST /api/auth/login', 'GET /api/browse-directories',
]);

export const authPlugin = fp(async function authPlugin(app: FastifyInstance) {
  app.decorateRequest('user', undefined);
  app.addHook('onRequest', async (request, reply) => {
    const pathname = request.url.split('?', 1)[0];
    if (!pathname.startsWith('/api/')) return;

    const token = request.cookies[SESSION_COOKIE_NAME];
    const user = token ? validateSession(token) : null;
    if (user) request.user = user;

    if (publicRoutes.has(`${request.method} ${pathname}`) || pathname === '/api/auth/logout') return;
    if (!user) return reply.code(401).send({ error: 'Not authenticated' });
  });
});

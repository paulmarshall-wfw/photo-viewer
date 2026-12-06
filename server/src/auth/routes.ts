import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { SESSION_COOKIE_NAME, type LoginRequest } from '@photo-viewer/shared';
import { config } from '../config.js';
import { loginWithPassword, logoutUser, normalizeEmail, publicUser, sessionMaxAge } from './service.js';
import { AccountError } from './password.js';

const sessionCookie = { path: '/', httpOnly: true, sameSite: 'strict' as const, secure: config.secureSessionCookie };

export function setSessionCookie(reply: FastifyReply, token: string) {
  reply.setCookie(SESSION_COOKIE_NAME, token, { ...sessionCookie, maxAge: sessionMaxAge });
}

export function clearSessionCookie(reply: FastifyReply) {
  reply.clearCookie(SESSION_COOKIE_NAME, sessionCookie);
}

export function accountRouteError(error: unknown, reply: FastifyReply) {
  if (error instanceof AccountError) return reply.code(error.status).send({ error: error.message });
  throw error;
}

export async function requireSameOrigin(request: FastifyRequest, reply: FastifyReply) {
  const origin = request.headers.origin;
  if (request.headers['sec-fetch-site'] === 'cross-site') {
    return reply.code(403).send({ error: 'Open Photo Viewer directly to continue.' });
  }
  // Command-line clients may omit Origin. Browsers always send it for these writes.
  if (!origin) return;
  const protocol = config.secureSessionCookie ? 'https:' : 'http:';
  if (origin !== `${protocol}//${request.headers.host}`) {
    return reply.code(403).send({ error: 'Open Photo Viewer directly to continue.' });
  }
}

export async function authRoutes(app: FastifyInstance) {
  const windowMs = 5 * 60 * 1000;
  const attempts = new Map<string, number>();
  let windowEnd = 0;
  let totalAttempts = 0;

  app.get('/api/auth/me', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (!request.user) return reply.code(401).send({ error: 'Not authenticated' });
    return { user: publicUser(request.user) };
  });

  app.post<{ Body: LoginRequest }>('/api/auth/login', { preHandler: requireSameOrigin, bodyLimit: 4096 }, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const email = normalizeEmail(request.body?.email);
    const now = Date.now();
    if (now >= windowEnd) {
      attempts.clear();
      totalAttempts = 0;
      windowEnd = now + windowMs;
    }
    const key = email ?? '';
    const prior = attempts.get(key) ?? 0;
    if (prior >= 8 || totalAttempts >= 120) {
      return reply.header('Retry-After', String(Math.ceil((windowEnd - now) / 1000)))
        .code(429).send({ error: 'Too many sign-in attempts. Try again shortly.' });
    }
    totalAttempts++;
    attempts.set(key, prior + 1);

    try {
      const result = email ? await loginWithPassword(email, request.body?.password) : null;
      if (!result) return reply.code(401).send({ error: 'Email address or password is incorrect.' });
      attempts.delete(key);
      setSessionCookie(reply, result.sessionToken);
      return { user: result.user };
    } catch (error) {
      return accountRouteError(error, reply);
    }
  });

  app.post('/api/auth/logout', { preHandler: requireSameOrigin }, async (request, reply) => {
    if (request.user?.sessionToken) logoutUser(request.user.sessionToken);
    clearSessionCookie(reply);
    return { success: true };
  });
}

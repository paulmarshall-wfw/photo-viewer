import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import type { FastifyInstance } from 'fastify';
import type { CreateUserRequest, SetupRequest, UpdateUserRequest } from '@photo-viewer/shared';
import { config } from '../config.js';
import { createUser, getAllUsers, initializeAdmin, revokeUser, updateUser } from '../auth/service.js';
import { accountRouteError, clearSessionCookie, requireSameOrigin, setSessionCookie } from '../auth/routes.js';
import { isSetupComplete, clearLibraryDerivedState } from './service.js';
import { getIndexProgress, isIndexing, runIndex, validateIndexTarget } from '../photos/indexer.js';
import { snapshotAlbumMembershipByPath } from '../albums/membership-snapshot.js';
import { libraryLocation, prepareRelocation, verifyRelocation } from './library-relocation.js';

export async function adminRoutes(app: FastifyInstance) {
  // Setup status (public). Exposes setupLibraryPath when the server was
  // launched with SETUP_LIBRARY_PATH set so the client can hide the picker.
  app.get('/api/setup/status', async () => {
    return {
      needsSetup: !isSetupComplete(),
      setupLibraryPath: config.setupLibraryPath,
    };
  });

  app.post<{ Body: SetupRequest }>('/api/setup', { preHandler: requireSameOrigin, bodyLimit: 8192 }, async (request, reply) => {
    if (isSetupComplete()) return reply.code(409).send({ error: 'Setup already completed.' });
    const body = request.body;
    const photosPath = body?.photosPath || config.setupLibraryPath;
    if (!body || typeof photosPath !== 'string' || !fs.existsSync(photosPath) || !fs.statSync(photosPath).isDirectory()) {
      return reply.code(400).send({ error: 'Choose an existing photo library folder.' });
    }
    try {
      const { user, sessionToken } = await initializeAdmin(body, photosPath, true);
      if (sessionToken) setSessionCookie(reply, sessionToken);
      return { user };
    } catch (error) {
      return accountRouteError(error, reply);
    }
  });

  app.get('/api/admin/users', async (request, reply) => {
    if (request.user?.role !== 'admin') return reply.code(403).send({ error: 'Admin access required.' });
    reply.header('Cache-Control', 'no-store');
    return { users: getAllUsers() };
  });

  app.post<{ Body: CreateUserRequest }>('/api/admin/users', { preHandler: requireSameOrigin, bodyLimit: 4096 }, async (request, reply) => {
    if (request.user?.role !== 'admin' || !request.user.sessionToken) {
      return reply.code(403).send({ error: 'Admin access required.' });
    }
    try {
      if (!request.body) return reply.code(400).send({ error: 'Enter the account details.' });
      const user = await createUser(request.body, request.user.sessionToken);
      return reply.code(201).send({ user });
    } catch (error) {
      return accountRouteError(error, reply);
    }
  });

  app.patch<{ Params: { id: string }; Body: UpdateUserRequest }>('/api/admin/users/:id', { preHandler: requireSameOrigin, bodyLimit: 4096 }, async (request, reply) => {
    if (request.user?.role !== 'admin' || !request.user.sessionToken) {
      return reply.code(403).send({ error: 'Admin access required.' });
    }
    try {
      const { user, credentialsChanged } = await updateUser(request.params.id, request.body ?? {}, request.user.sessionToken);
      const signInRequired = user.id === request.user.id && credentialsChanged;
      if (signInRequired) clearSessionCookie(reply);
      return { user, signInRequired };
    } catch (error) {
      return accountRouteError(error, reply);
    }
  });

  app.delete<{ Params: { id: string } }>('/api/admin/users/:id', { preHandler: requireSameOrigin }, async (request, reply) => {
    if (request.user?.role !== 'admin' || !request.user.sessionToken) {
      return reply.code(403).send({ error: 'Admin access required.' });
    }
    try {
      revokeUser(request.params.id, request.user.sessionToken);
      return { success: true };
    } catch (error) {
      return accountRouteError(error, reply);
    }
  });

  // Browse directories (available during setup or to admins)
  app.get<{ Querystring: { path?: string } }>('/api/browse-directories', async (request, reply) => {
    const isSetup = !isSetupComplete();
    const isAdmin = request.user?.role === 'admin';
    if (!isSetup && !isAdmin) {
      return reply.code(403).send({ error: 'Admin access required' });
    }

    const requestedPath = request.query.path || os.homedir();
    let resolvedPath: string;
    try {
      resolvedPath = path.resolve(requestedPath);
    } catch {
      return reply.code(400).send({ error: 'Invalid path' });
    }

    if (!fs.existsSync(resolvedPath)) {
      return reply.code(400).send({ error: 'Path does not exist' });
    }

    try {
      const stat = fs.statSync(resolvedPath);
      if (!stat.isDirectory()) {
        return reply.code(400).send({ error: 'Path is not a directory' });
      }

      const entries = fs.readdirSync(resolvedPath, { withFileTypes: true });
      const directories = entries
        .filter(e => e.isDirectory() && !e.name.startsWith('.'))
        .map(e => ({ name: e.name, path: path.join(resolvedPath, e.name) }))
        .sort((a, b) => a.name.localeCompare(b.name));

      const parentPath = path.dirname(resolvedPath);

      // List mounted volumes/drives for quick navigation
      const volumes: { name: string; path: string }[] = [];
      try {
        // macOS: external drives at /Volumes
        if (fs.existsSync('/Volumes')) {
          const volEntries = fs.readdirSync('/Volumes', { withFileTypes: true });
          for (const v of volEntries) {
            if (v.isDirectory() || v.isSymbolicLink()) {
              volumes.push({ name: v.name, path: path.join('/Volumes', v.name) });
            }
          }
        }
        // Linux: /mnt and /media
        for (const mountRoot of ['/mnt', `/media/${os.userInfo().username}`, '/media']) {
          if (fs.existsSync(mountRoot)) {
            try {
              const mountEntries = fs.readdirSync(mountRoot, { withFileTypes: true });
              for (const m of mountEntries) {
                if (m.isDirectory()) {
                  const mPath = path.join(mountRoot, m.name);
                  if (!volumes.some(v => v.path === mPath)) {
                    volumes.push({ name: m.name, path: mPath });
                  }
                }
              }
            } catch {}
          }
        }
      } catch {}

      return {
        currentPath: resolvedPath,
        parentPath: parentPath !== resolvedPath ? parentPath : null,
        directories,
        volumes: volumes.sort((a, b) => a.name.localeCompare(b.name)),
      };
    } catch {
      return reply.code(403).send({ error: 'Cannot read directory' });
    }
  });

  // Admin: get storage config
  app.get('/api/admin/config', async (request, reply) => {
    if (request.user?.role !== 'admin') {
      return reply.code(403).send({ error: 'Admin access required' });
    }
    return libraryLocation();
  });

  // Retain the old endpoint as a safe failure for older clients.
  app.put<{ Body: { photosPath: string } }>('/api/admin/config', async (request, reply) => {
    if (request.user?.role !== 'admin') {
      return reply.code(403).send({ error: 'Admin access required' });
    }

    return reply.code(409).send({ error: 'Use Photo Library in Settings to prepare, verify and confirm a safe relocation.' });
  });

  for (const operation of ['prepare', 'verify', 'complete', 'cancel'] as const) {
    app.post<{ Body: { photosPath?: string } }>(`/api/admin/library/${operation}`, async (request, reply) => {
      if (request.user?.role !== 'admin') return reply.code(403).send({ error: 'Admin access required' });
      if (isIndexing()) return reply.code(409).send({ error: 'Wait for indexing to finish before relocating the library.' });
      try {
        if (operation === 'prepare') return await prepareRelocation();
        return await verifyRelocation(request.body?.photosPath || '', operation === 'complete', operation === 'cancel');
      } catch (error) {
        return reply.code(409).send({ error: error instanceof Error ? error.message : 'Library relocation could not be completed.' });
      }
    });
  }

  // Admin: clear indexed library state without touching original photo files.
  app.post('/api/admin/index/clear', async (request, reply) => {
    if (request.user?.role !== 'admin') {
      return reply.code(403).send({ error: 'Admin access required' });
    }

    if (isIndexing()) {
      return reply.code(409).send({ error: 'Indexing is currently running' });
    }

    clearLibraryDerivedState();
    return { success: true };
  });

  // Admin: clear indexed library state, re-index the full library, and restore
  // album memberships whose source files/folders still exist after indexing.
  app.post('/api/admin/index/clear-and-reindex', async (request, reply) => {
    if (request.user?.role !== 'admin') {
      return reply.code(403).send({ error: 'Admin access required' });
    }

    if (isIndexing()) {
      return reply.code(409).send({ error: 'Indexing is currently running' });
    }

    try {
      validateIndexTarget();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Invalid index target';
      return reply.code(400).send({ error: message });
    }

    const albumSnapshot = snapshotAlbumMembershipByPath();
    clearLibraryDerivedState();

    runIndex(undefined, { includeSubfolders: true, restoreAlbumMembershipSnapshot: albumSnapshot }).catch(err => {
      request.log.error(err, 'Clear and re-index failed');
    });

    return { status: 'started', progress: getIndexProgress() };
  });
}

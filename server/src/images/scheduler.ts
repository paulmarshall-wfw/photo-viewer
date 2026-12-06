import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { eq } from 'drizzle-orm';
import { getPhotosPath } from '../admin/service.js';
import { isRelocationLocked } from '../admin/library-relocation.js';
import { getDb } from '../db/connection.js';
import { photos } from '../db/schema.js';
import { getPreviewPath, getThumbnailPath } from './cache.js';
import type { ImageWork } from './image-worker.js';

export type ImagePhoto = typeof photos.$inferSelect;
export type ImageKind = ImageWork['kind'];
type Lane = 'interactive' | 'large' | 'background';
type Waiter = { interactive: boolean; finish: (error?: Error) => void };
type Work = {
  key: string;
  root: string;
  photo: ImagePhoto;
  kind: ImageKind;
  large: boolean;
  started: boolean;
  timedOut?: boolean;
  waiters: Set<Waiter>;
};

export class ImageUnavailable extends Error {}

const sourceRuntime = import.meta.url.endsWith('.ts');
const workerPath = fileURLToPath(new URL(sourceRuntime ? './image-worker.ts' : './image-worker.js', import.meta.url));
const capacity = { interactive: 2, large: 1, background: 1 };
const running = { interactive: 0, large: 0, background: 0 };
const workByKey = new Map<string, Work>();
const queue: Work[] = [];
const maxInteractiveWaiters = 128;
let interactiveWaiters = 0;

export function imagePath(kind: ImageKind, id: string) {
  return kind === 'thumbnail' ? getThumbnailPath(id) : getPreviewPath(id);
}

export function isImageCached(photo: ImagePhoto, kind: ImageKind) {
  const file = fs.statSync(imagePath(kind, photo.id), { throwIfNoEntry: false });
  return !!file?.isFile() && file.size > 0 && file.mtimeMs >= Date.parse(photo.fileModifiedAt);
}

function isLarge(photo: ImagePhoto, kind: ImageKind) {
  return kind === 'preview' || ['tiff', 'raw', 'psd'].includes(photo.format) || photo.fileSize >= 32 * 1024 * 1024;
}

function hasBrowser(work: Work) {
  return [...work.waiters].some(waiter => waiter.interactive);
}

function laneFor(work: Work): Lane {
  if (work.large) return 'large';
  return hasBrowser(work) ? 'interactive' : 'background';
}

function spawnWorker(mode: string, input: string) {
  const loader = sourceRuntime ? ['--import', 'tsx'] : [];
  return spawn(process.execPath, [...loader, workerPath, mode, input], { detached: true, stdio: 'ignore' });
}

function killWorker(child: ChildProcess) {
  if (!child.pid) return;
  try { process.kill(-child.pid, 'SIGKILL'); } catch { child.kill('SIGKILL'); }
}

let probe: Promise<boolean> | undefined;
export function probeImageLibrary(root: string): Promise<boolean> {
  if (probe) return probe;
  probe = new Promise<boolean>(resolve => {
    const child = spawnWorker('probe', root);
    const timer = setTimeout(() => {
      resolve(false);
      killWorker(child);
    }, 8000);
    child.once('error', () => resolve(false));
    child.once('close', code => {
      clearTimeout(timer);
      probe = undefined;
      resolve(code === 0);
    });
  });
  return probe;
}

export function requestImage(photo: ImagePhoto, kind: ImageKind, options: { interactive: boolean; signal?: AbortSignal }) {
  if (isImageCached(photo, kind)) return Promise.resolve();
  const root = getPhotosPath();
  if (!root || isRelocationLocked()) return Promise.reject(new ImageUnavailable('Photo library is unavailable.'));
  if (options.signal?.aborted) return Promise.reject(new ImageUnavailable('Request disconnected.'));
  if (options.interactive && interactiveWaiters >= maxInteractiveWaiters) {
    return Promise.reject(new ImageUnavailable('Image queue is busy. Please retry.'));
  }

  const key = JSON.stringify([root, photo.id, kind, photo.fileModifiedAt, photo.fileSize]);
  let work = workByKey.get(key);
  if (!work) {
    work = { key, root, photo, kind, large: isLarge(photo, kind), started: false, waiters: new Set() };
    workByKey.set(key, work);
    queue.push(work);
  }
  const job = work;
  if (job.timedOut) return Promise.reject(new ImageUnavailable('Image worker is still recovering.'));
  return new Promise<void>((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const abort = () => waiter.finish(new ImageUnavailable('Request disconnected.'));
    const waiter: Waiter = {
      interactive: options.interactive,
      finish(error) {
        if (!job.waiters.delete(waiter)) return;
        clearTimeout(timer);
        options.signal?.removeEventListener('abort', abort);
        if (options.interactive) interactiveWaiters--;
        if (!job.started && job.waiters.size === 0) {
          queue.splice(queue.indexOf(job), 1);
          workByKey.delete(job.key);
        }
        if (error) reject(error);
        else resolve();
      },
    };
    job.waiters.add(waiter);
    if (options.interactive) interactiveWaiters++;
    timer = setTimeout(() => waiter.finish(new ImageUnavailable('Image is taking too long. Please retry.')),
      job.large ? 125_000 : 35_000);
    options.signal?.addEventListener('abort', abort, { once: true });
    dispatch();
  });
}

function dispatch() {
  for (const lane of ['interactive', 'large', 'background'] as const) {
    while (running[lane] < capacity[lane]) {
      const job = queue.find(item => laneFor(item) === lane && hasBrowser(item))
        ?? queue.find(item => laneFor(item) === lane);
      if (!job) break;
      queue.splice(queue.indexOf(job), 1);
      job.started = true;
      running[lane]++;
      run(job, lane);
    }
  }
}

function run(job: Work, lane: Lane) {
  const temporaryId = `.pending-${randomUUID()}`;
  const temporaryPath = imagePath(job.kind, temporaryId);
  const { filePath, fileModifiedAt, fileSize, format } = job.photo;
  const input: ImageWork = { filePath, fileModifiedAt, fileSize, format, kind: job.kind, root: job.root, temporaryId };
  const child = spawnWorker('render', JSON.stringify(input));
  let failure: Error | undefined;
  const timer = setTimeout(() => {
    job.timedOut = true;
    failure = new ImageUnavailable('Image generation timed out.');
    for (const waiter of job.waiters) waiter.finish(failure);
    killWorker(child);
  }, job.large ? 120_000 : 30_000);
  child.once('error', () => { failure = new ImageUnavailable('Image worker could not start.'); });
  child.once('close', code => {
    clearTimeout(timer);
    try {
      if (failure) throw failure;
      if (code !== 0 || !fs.statSync(temporaryPath).size) throw new Error('Image could not be generated.');
      const current = getDb().select().from(photos).where(eq(photos.id, job.photo.id)).get();
      if (!current || current.fileModifiedAt !== job.photo.fileModifiedAt || current.fileSize !== job.photo.fileSize ||
          current.filePath !== job.photo.filePath || getPhotosPath() !== job.root || isRelocationLocked()) {
        throw new ImageUnavailable('The source changed. Please retry.');
      }
      const output = imagePath(job.kind, current.id);
      fs.renameSync(temporaryPath, output);
      const fields = job.kind === 'thumbnail'
        ? { hasThumbnail: true, thumbnailPath: output }
        : { hasPreview: true, previewPath: output };
      getDb().update(photos).set(fields).where(eq(photos.id, current.id)).run();
    } catch (error) {
      failure = error instanceof Error ? error : new Error('Image could not be generated.');
    } finally {
      try { fs.rmSync(temporaryPath, { force: true }); } catch { /* Startup removes abandoned staging files. */ }
      workByKey.delete(job.key);
      running[lane]--;
      for (const waiter of job.waiters) waiter.finish(failure);
      dispatch();
    }
  });
}

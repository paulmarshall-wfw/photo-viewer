import fs from 'node:fs';
import path from 'node:path';
import { and, asc, count, eq, gt, lte } from 'drizzle-orm';
import type { ThumbnailJobAction, ThumbnailJobStatus } from '@photo-viewer/shared';
import { getPhotosPath } from '../admin/service.js';
import { isRelocationLocked } from '../admin/library-relocation.js';
import { config } from '../config.js';
import { getDb } from '../db/connection.js';
import { folders, photos } from '../db/schema.js';
import { isIndexing } from '../photos/indexer.js';
import { isImageCached, probeImageLibrary, requestImage } from './scheduler.js';

type Job = {
  scope: string | null;
  root: string;
  owner: string;
  cutoff: string;
  cursor: string;
  status: ThumbnailJobStatus;
  retry: string[];
  failures: string[];
};

export class ThumbnailJobError extends Error {
  constructor(public statusCode: number, message: string) { super(message); }
}

function statePath() { return path.join(config.dataDir, 'thumbnail-jobs.json'); }

let jobs: Job[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;
let running = false;
let stopped = false;
let checkpointError = false;
let logError: (error: unknown) => void = () => {};

function checkpoint() {
  const filename = statePath();
  const fd = fs.openSync(`${filename}.tmp`, 'w', 0o600);
  try {
    fs.writeFileSync(fd, JSON.stringify({ version: 1, jobs }));
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(`${filename}.tmp`, filename);
}

function active(job: Job) {
  return job.status.state === 'running' || job.status.state === 'waiting';
}

function findJob(scope: string | null) {
  const root = getPhotosPath();
  return jobs.find(job => job.scope === scope && job.root === root);
}

export function thumbnailStatus(scope: string | null) {
  const status = findJob(scope)?.status;
  return status && checkpointError && status.state !== 'complete'
    ? { ...status, state: 'error' as const, message: 'Thumbnail progress could not be saved. Check local app storage.' }
    : status ?? null;
}

function filterFor(scope: string | null, cutoff: string) {
  return and(scope === null ? undefined : eq(photos.folderPath, scope), lte(photos.indexedAt, cutoff));
}

export function changeThumbnailJob(scope: string | null, owner: string, action: ThumbnailJobAction) {
  const root = getPhotosPath();
  if (!root) throw new ThumbnailJobError(409, 'Set up the photo library first.');
  if (scope !== null && scope !== '' && !getDb().select().from(folders).where(eq(folders.path, scope)).get()) {
    throw new ThumbnailJobError(404, 'Folder not found.');
  }
  const previous = structuredClone(jobs);
  jobs = jobs.filter(job => job.root === root);
  let job = findJob(scope);
  if (action === 'start' && (!job || job.status.state === 'complete')) {
    const folderJobs = jobs.filter(item => item.scope !== null && active(item));
    if (scope !== null && (folderJobs.length >= 8 || folderJobs.some(item => item.owner === owner))) {
      throw new ThumbnailJobError(409, 'Thumbnail generation is busy. Try again after a folder job finishes.');
    }
    const cutoff = new Date().toISOString();
    const total = getDb().select({ total: count() }).from(photos).where(filterFor(scope, cutoff)).get()!.total;
    job = {
      scope, root, owner, cutoff, cursor: '', retry: [], failures: [],
      status: { state: 'running', total, checked: 0, generated: 0, cached: 0, failed: 0 },
    };
    jobs = [job, ...jobs.filter(item => item.scope !== scope)];
    const finished = jobs.filter(item => item.scope !== null && !active(item));
    if (finished.length > 32) {
      const oldest = new Set(finished.slice(32));
      jobs = jobs.filter(item => !oldest.has(item));
    }
  } else if (job && action === 'pause' && active(job)) {
    job.status.state = 'paused';
    delete job.status.message;
  } else if (job && action === 'resume' && job.status.state === 'paused') {
    job.status.state = 'running';
  } else if (job && action === 'retry' && job.status.state === 'complete' && job.failures.length) {
    job.retry = job.failures;
    job.failures = [];
    job.status.state = 'running';
    job.status.failed = job.retry.length;
  }
  try {
    checkpoint();
    checkpointError = false;
  } catch (error) {
    // Preserve live object references while a worker is in flight.
    for (const current of jobs) {
      const saved = previous.find(item => item.root === current.root && item.scope === current.scope);
      if (saved) Object.assign(current, saved);
    }
    jobs = previous.map(saved => jobs.find(item => item.root === saved.root && item.scope === saved.scope) ?? saved);
    throw error;
  }
  wake(0);
  return job?.status ?? null;
}

function setWaiting(job: Job, message: string) {
  if (!active(job) || (job.status.state === 'waiting' && job.status.message === message)) return;
  job.status.state = 'waiting';
  job.status.message = message;
  checkpoint();
}

function nextPhoto(job: Job) {
  return getDb().select().from(photos)
    .where(and(filterFor(job.scope, job.cutoff), gt(photos.id, job.cursor)))
    .orderBy(asc(photos.id)).limit(1).get();
}

async function advance(job: Job) {
  const first = nextPhoto(job);
  const retrying = !first && job.retry.length > 0;
  const photo = first ?? (retrying
    ? getDb().select().from(photos).where(and(filterFor(job.scope, job.cutoff), eq(photos.id, job.retry[0]))).get()
    : undefined);
  if (!photo && !retrying) {
    job.status.total = job.status.checked;
    job.status.state = 'complete';
    checkpoint();
    return;
  }

  let outcome: 'cached' | 'generated' | 'failed' = 'failed';
  if (photo) {
    if (isImageCached(photo, 'thumbnail')) outcome = 'cached';
    else {
      try {
        await requestImage(photo, 'thumbnail', { interactive: false });
        outcome = 'generated';
      } catch {
        if (isIndexing() || isRelocationLocked() || getPhotosPath() !== job.root) return;
        if (!(await probeImageLibrary(job.root))) {
          setWaiting(job, 'Waiting for the photo library to reconnect.');
          return;
        }
      }
    }
  }

  if (retrying) {
    const id = job.retry.shift()!;
    if (outcome === 'failed') job.failures.push(id);
    else job.status[outcome]++;
  } else if (photo) {
    job.cursor = photo.id;
    job.status.checked++;
    if (outcome === 'failed') job.retry.push(photo.id);
    else job.status[outcome]++;
  }
  job.status.failed = job.retry.length + job.failures.length;
}

function wake(delay: number) {
  if (stopped || running) return;
  clearTimeout(timer);
  timer = setTimeout(() => { void run(); }, delay);
  timer.unref();
}

async function run() {
  if (running || stopped) return;
  running = true;
  let delay = 0;
  try {
    if (checkpointError) return;
    const root = getPhotosPath();
    const pending = jobs.filter(job => active(job) && job.root === root);
    const job = pending.find(item => item.scope !== null) ?? pending[0];
    if (!job) return;
    if (isIndexing() || isRelocationLocked()) {
      setWaiting(job, 'Waiting for library maintenance to finish.');
      delay = 3000;
      return;
    }
    // Probe at the start and when resuming. Render workers validate the source per image.
    if ((job.status.state === 'waiting' || job.status.checked === 0) && !(await probeImageLibrary(job.root))) {
      setWaiting(job, 'Waiting for the photo library to reconnect.');
      delay = 5000;
      return;
    }
    if (!active(job) || stopped) return;
    job.status.state = 'running';
    delete job.status.message;
    for (let step = 0; step < 32 && active(job) && !stopped; step++) {
      if (isIndexing() || isRelocationLocked() || getPhotosPath() !== job.root) break;
      if (job.scope === null && jobs.some(item => item.root === root && item.scope !== null && active(item))) break;
      await advance(job);
      if (thumbnailStatus(job.scope)?.state === 'waiting') {
        delay = 5000;
        break;
      }
    }
    checkpoint();
  } catch (error) {
    checkpointError = true;
    logError(error);
  } finally {
    running = false;
    if (!checkpointError && jobs.some(job => active(job) && job.root === getPhotosPath())) wake(Math.max(10, delay));
  }
}

export function startThumbnailJobs(logger: (error: unknown) => void) {
  logError = logger;
  stopped = false;
  try {
    const saved = JSON.parse(fs.readFileSync(statePath(), 'utf8')) as { version: number; jobs: Job[] };
    if (saved.version !== 1 || !Array.isArray(saved.jobs)) throw new Error('Unrecognized thumbnail checkpoint');
    jobs = saved.jobs;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      checkpointError = true;
      logError(error);
    }
  }
  if (jobs.some(active)) wake(0);
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

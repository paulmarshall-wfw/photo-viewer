import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import Database from 'better-sqlite3';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'photo-viewer-relocation-'));
const source = path.join(root, 'library', 'original');
const target = path.join(root, 'library', 'moved');
process.env.DATA_DIR = path.join(root, 'server', 'data');
process.env.SETUP_LIBRARY_PATH = path.join(root, 'library');
process.env.PHOTO_LIBRARY_HOST_PATH = '/example/Docker host/photos';
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });
fs.mkdirSync(path.join(source, 'family'), { recursive: true });
fs.writeFileSync(path.join(source, 'family', 'photo.jpg'), 'synthetic-photo-original');
fs.writeFileSync(path.join(source, 'family', 'photo.jpg.xmp'), 'synthetic-sidecar');
fs.writeFileSync(path.join(source, 'family', 'photo.jpg.story.md'), 'synthetic-story');
fs.cpSync(source, target, { recursive: true });
if (process.argv.includes('--serve')) fs.cpSync(path.resolve('client/dist'), path.join(root,'client/dist'), { recursive: true });

const { runMigrations } = await import('../server/dist/db/migrate.js');
const { getSqlite, closeDb } = await import('../server/dist/db/connection.js');
const { setConfig, getPhotosPath } = await import('../server/dist/admin/service.js');
const { buildApp } = await import('../server/dist/app.js');
const { SESSION_COOKIE_NAME } = await import('../packages/shared/dist/constants.js');
const { hashPassword } = await import('../server/dist/auth/password.js');
const adminToken = 'test-admin'.padEnd(32, 'a');
const readerToken = 'test-reader'.padEnd(32, 'a');
runMigrations();
const db = getSqlite();
db.exec(`
 INSERT INTO users (id,email,role,session_token,created_at) VALUES ('admin','test@example.invalid','admin','test-admin','2026-11-09'), ('reader','reader@example.invalid','user','test-reader','2026-11-09');
 INSERT INTO folders (id,path,name,indexed_at) VALUES ('root','','Library','2026-11-09'), ('folder','family','Family','2026-11-09');
 INSERT INTO photos (id,folder_path,filename,file_path,file_size,file_modified_at,format,title,caption,indexed_at) VALUES ('photo','family','photo.jpg','family/photo.jpg',24,'2026-11-09','jpeg','Keep title','Keep caption','2026-11-09');
 INSERT INTO comments (id,photo_id,user_id,body,created_at) VALUES ('comment','photo','admin','Keep comment','2026-11-09');
 INSERT INTO people_tags (id,name) VALUES ('person','Family');
 INSERT INTO photo_people_tags VALUES ('photo','person','2026-11-09');
 INSERT INTO albums VALUES ('album','Family','private','admin','2026-11-09','2026-11-09');
 INSERT INTO album_photos VALUES ('album','photo','admin','2026-11-09');
 INSERT INTO album_folders VALUES ('album','family','admin','2026-11-09');
 INSERT INTO album_photo_exclusions VALUES ('album','photo','admin','2026-11-09');
 INSERT INTO reactions VALUES ('reaction','photo','admin','heart','2026-11-09');
 INSERT INTO photo_follows VALUES ('photo','admin','2026-11-09');
 INSERT INTO activity VALUES ('activity','admin','photo','edit','keep','2026-11-09');
 INSERT INTO notifications (id,user_id,photo_id,actor_id,action_type,created_at) VALUES ('notification','admin','photo','admin','edit','2026-11-09');
`);
// Derive the synthetic file size rather than relying on a magic fixture length.
db.prepare('UPDATE photos SET file_size = ?').run(fs.statSync(path.join(source, 'family/photo.jpg')).size);
const setSession = db.prepare('UPDATE users SET password_hash = ?, session_token = ?, session_expires_at = ? WHERE id = ?');
const future = new Date(Date.now() + 3600_000).toISOString();
setSession.run(await hashPassword('relocation fixture administrator'), adminToken, future, 'admin');
setSession.run(await hashPassword('relocation fixture reader'), readerToken, future, 'reader');
setConfig('photos_path', source);
setConfig('setup_complete', 'true');
const tables = ['photos','folders','comments','people_tags','photo_people_tags','albums','album_photos','album_folders','album_photo_exclusions','reactions','photo_follows','activity','notifications'];
const snapshot = () => Object.fromEntries(tables.map(table => [table, db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all()]));
const before = snapshot();
let app = await buildApp();
app.log.level = 'silent';
const call = (method, url, payload = {}, token = adminToken) => app.inject({ method, url, payload: method === 'GET' ? undefined : payload, headers: { cookie: `${SESSION_COOKIE_NAME}=${token}` } });

try {
  assert.equal((await call('POST','/api/admin/library/prepare',{},readerToken)).statusCode,403);
  assert.equal((await call('PUT','/api/admin/config',{ photosPath: target })).statusCode,409);
  assert.deepEqual(snapshot(), before);
  const prepared = await call('POST','/api/admin/library/prepare');
  assert.equal(prepared.statusCode,200,prepared.body);
  const backup = new Database(path.join(process.env.DATA_DIR,prepared.json().relocation.backup), { readonly: true });
  assert.equal(backup.pragma('quick_check', { simple: true }), 'ok');
  assert.equal(backup.prepare('SELECT body FROM comments').get().body,'Keep comment');
  backup.close();
  assert.equal((await call('POST','/api/index')).statusCode,409);
  assert.equal((await call('POST','/api/admin/index/clear')).statusCode,409);
  assert.equal((await call('POST','/api/admin/index/clear-and-reindex')).statusCode,409);
  assert.equal((await call('POST','/api/comments',{ body: 'blocked' })).statusCode,409);
  assert.equal((await call('POST','/api/admin/library/prepare')).statusCode,409);

  // Restart must preserve the pending move and its mutation guard.
  await app.close();
  app = await buildApp();
  app.log.level = 'silent';
  assert.ok((await call('GET','/api/admin/config')).json().relocation);
  assert.equal((await call('POST','/api/index')).statusCode,409);
  const restart = spawnSync(process.execPath, ['--input-type=module', '-e', `const {isRelocationLocked}=await import('./server/dist/admin/library-relocation.js'); if(!isRelocationLocked()) process.exit(1);`], { cwd: process.cwd(), env: process.env, encoding: 'utf8' });
  assert.equal(restart.status,0,restart.stderr);

  fs.renameSync(path.join(target,'family/photo.jpg'),path.join(target,'family/missing.jpg'));
  assert.equal((await call('POST','/api/admin/library/complete',{ photosPath: target })).statusCode,409);
  fs.renameSync(path.join(target,'family/missing.jpg'),path.join(target,'family/photo.jpg'));
  const altered = fs.readFileSync(path.join(source,'family/photo.jpg'));
  altered[0] ^= 1;
  fs.writeFileSync(path.join(target,'family/photo.jpg'), altered);
  assert.equal((await call('POST','/api/admin/library/verify',{ photosPath: target })).statusCode,409);
  fs.copyFileSync(path.join(source,'family/photo.jpg'),path.join(target,'family/photo.jpg'));
  fs.writeFileSync(path.join(target,'family/photo.jpg.xmp'),'changed sidecar');
  assert.equal((await call('POST','/api/admin/library/verify',{ photosPath: target })).statusCode,409);
  fs.copyFileSync(path.join(source,'family/photo.jpg.xmp'),path.join(target,'family/photo.jpg.xmp'));
  assert.equal((await call('POST','/api/admin/library/verify',{ photosPath: root })).statusCode,409);
  assert.equal((await call('POST','/api/admin/library/verify',{ photosPath: target })).statusCode,200);
  // Confirm rechecks contents, even if a prior verification succeeded.
  fs.unlinkSync(path.join(target,'family/photo.jpg.story.md'));
  assert.equal((await call('POST','/api/admin/library/complete',{ photosPath: target })).statusCode,409);
  assert.equal(getPhotosPath(),source);
  assert.deepEqual(snapshot(),before);
  fs.copyFileSync(path.join(source,'family/photo.jpg.story.md'),path.join(target,'family/photo.jpg.story.md'));
  assert.equal((await call('POST','/api/admin/library/complete',{ photosPath: target })).statusCode,200);
  assert.equal(getPhotosPath(),target);
  assert.deepEqual(snapshot(),before);
  assert.equal((await call('GET','/api/admin/config')).json().relocation,null);

  assert.equal((await call('POST','/api/admin/library/prepare')).statusCode,200);
  fs.renameSync(target,`${target}-disconnected`);
  assert.equal((await call('POST','/api/admin/library/cancel')).statusCode,409);
  assert.ok((await call('GET','/api/admin/config')).json().relocation);
  fs.renameSync(`${target}-disconnected`,target);
  assert.equal((await call('POST','/api/admin/library/cancel')).statusCode,200);
  assert.deepEqual(snapshot(),before);
  // A Docker remount keeps /library unchanged while its physical source moves.
  assert.equal((await call('POST','/api/admin/library/prepare')).statusCode,200);
  fs.renameSync(target,`${target}-old-mount`);
  fs.cpSync(source,target,{recursive:true});
  assert.equal((await call('POST','/api/admin/library/complete',{photosPath:target})).statusCode,200);
  assert.deepEqual(snapshot(),before);
  console.log('PASS: authorization, restart persistence, backup recovery, mutation guards, missing/changed files and sidecars, mount boundary, confirmation recheck, cancellation and all annotation/membership rows preserved.');

  if (process.argv.includes('--serve')) {
    const address = await app.listen({ port: 0, host: '127.0.0.1' });
    console.log(`SYNTHETIC_BROWSER_URL=${address}`);
    console.log(`SYNTHETIC_FIXTURE=${root}`);
    await new Promise(resolve => { process.once('SIGTERM',resolve); process.once('SIGINT',resolve); });
  }
} finally {
  await app.close();
  closeDb();
  fs.rmSync(root,{ recursive: true, force: true });
}

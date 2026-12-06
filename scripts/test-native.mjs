import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import sharp from 'sharp';

const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'photo-viewer-native-'));
const library = path.join(temporary, 'nas');
const originalLibrary = path.join(temporary, 'nas-before-disconnect');
const data = path.join(temporary, 'persistent-data');
fs.mkdirSync(path.join(library, 'family'), { recursive: true });
fs.mkdirSync(data);
Object.assign(process.env, { DATA_DIR: data, CLIENT_DIST_DIR: path.resolve('client/dist'), SETUP_LIBRARY_PATH: library, LIBRARY_EXPECTED_ID: 'synthetic-library', ANNOTATION_STORAGE: 'local', PHOTO_VIEWER_RUNTIME: 'native' });
delete process.env.PHOTO_LIBRARY_HOST_PATH;
fs.writeFileSync(path.join(library, '.photo-viewer-library-id'), 'synthetic-library\n');
const pixels = Buffer.alloc(256 * 256 * 3);
for (let i = 0; i < pixels.length; i++) pixels[i] = (i * 17 + (i >> 4) * 31) % 256;
await sharp(pixels, { raw: { width: 256, height: 256, channels: 3 } }).jpeg().toFile(path.join(library, 'family/photo.jpg'));
await sharp(pixels, { raw: { width: 256, height: 256, channels: 3 } }).tiff().toFile(path.join(library, 'family/photo.tif'));
fs.writeFileSync(path.join(library, 'family/photo.jpg.xmp'), '<x:xmpmeta><rdf:RDF><rdf:Description><dc:title>Source title</dc:title><dc:description>Source caption</dc:description><photoshop:DateCreated>2001-01-01</photoshop:DateCreated></rdf:Description></rdf:RDF></x:xmpmeta>');
fs.writeFileSync(path.join(library, 'family/photo.jpg.story.md'), '---\nphoto: photo.jpg\n---\n\n## Source author — 1 January 2001\n\nSource story\n');
const converter = ['magick','convert'].find(command => spawnSync(command,['-version'],{stdio:'ignore'}).status===0);
if (converter) {
  const result = spawnSync(converter,[path.join(library,'family/photo.jpg'),path.join(library,'family/photo.psd')],{encoding:'utf8'});
  assert.equal(result.status,0,result.stderr);
}
const sourceFiles = fs.readdirSync(path.join(library,'family'));
const sourceHash = () => Object.fromEntries(sourceFiles.map(name => [name,createHash('sha256').update(fs.readFileSync(path.join(library,'family',name))).digest('hex')]));
const originalHash = sourceHash();
for (const name of sourceFiles) fs.chmodSync(path.join(library,'family',name),0o444);
fs.chmodSync(path.join(library,'family'),0o555);
fs.chmodSync(library,0o555);

const { runMigrations } = await import('../server/dist/db/migrate.js');
const { getSqlite, closeDb } = await import('../server/dist/db/connection.js');
const { buildApp } = await import('../server/dist/app.js');
const { runIndex } = await import('../server/dist/photos/indexer.js');
const { readStory } = await import('../server/dist/metadata/story.js');
const { generateThumbnail, generatePreviewFromPsd } = await import('../server/dist/images/preview-generator.js');
const { closeExifTool } = await import('../server/dist/metadata/exif-reader.js');
runMigrations();
let app = await buildApp(); app.log.level='silent';
let cookie='';
const request = (method,url,payload) => app.inject({method,url,...(payload ? {payload}:{}),headers:cookie ? {cookie}:{}});
try {
  const setup = await request('POST','/api/setup',{displayName:'Synthetic admin',email:'test@example.invalid',password:'native fixture administrator password'});
  assert.equal(setup.statusCode,200,setup.body);
  cookie=String(setup.headers['set-cookie']).split(';')[0];
  const db=getSqlite();
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM photos').get().n,0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM comments').get().n,0);
  assert.equal((await request('GET','/')).statusCode,200);
  assert.match((await request('GET','/')).body,/<div id="root">/);
  assert.equal((await request('GET','/api/ready')).statusCode,200);
  await runIndex(undefined,{includeSubfolders:true});
  const photo=db.prepare("SELECT * FROM photos WHERE file_path='family/photo.jpg'").get();
  const admin=db.prepare("SELECT id FROM users WHERE role='admin'").get().id;
  db.prepare("INSERT INTO comments (id,photo_id,user_id,body,created_at) VALUES ('preserved-comment',?,?, 'Keep comment','2026-11-10')").run(photo.id,admin);
  db.prepare("INSERT INTO people_tags (id,name) VALUES ('preserved-person','Family')").run();
  db.prepare("INSERT INTO photo_people_tags VALUES (?, 'preserved-person','2026-11-10')").run(photo.id);
  db.prepare("INSERT INTO albums VALUES ('preserved-album','Family','private',?,'2026-11-10','2026-11-10')").run(admin);
  db.prepare("INSERT INTO album_photos VALUES ('preserved-album',?,?,'2026-11-10')").run(photo.id,admin);
  db.prepare("INSERT INTO album_folders VALUES ('preserved-album','family',?,'2026-11-10')").run(admin);
  const memberships=()=>Object.fromEntries(['comments','photo_people_tags','album_photos','album_folders'].map(table=>[table,db.prepare(`SELECT * FROM ${table}`).all()]));
  const originalMemberships=memberships();
  assert.equal(photo.title,'Source title');
  assert.equal((await request('PATCH',`/api/photos/${photo.id}/title`,{title:'Local title'})).statusCode,200);
  assert.equal((await request('PATCH',`/api/photos/${photo.id}/caption`,{caption:''})).statusCode,200);
  assert.equal((await request('PATCH',`/api/photos/${photo.id}/date`,{dateTaken:''})).statusCode,200);
  assert.equal((await request('POST',`/api/photos/${photo.id}/story`,{content:'Local story'})).statusCode,200);
  assert.equal(readStory(path.join(library,'family/photo.jpg'),photo.id).length,2);
  assert.equal((await request('PATCH',`/api/photos/${photo.id}/story/1`,{content:'Edited local story'})).statusCode,200);
  assert.equal((await request('DELETE',`/api/photos/${photo.id}/story/1`)).statusCode,200);
  assert.equal((await request('DELETE',`/api/photos/${photo.id}/story/0`)).statusCode,200);
  assert.deepEqual(readStory(path.join(library,'family/photo.jpg'),photo.id),[]);
  await runIndex(undefined,{includeSubfolders:true});
  let indexed=db.prepare('SELECT * FROM photos WHERE id=?').get(photo.id);
  assert.equal(indexed.title,'Local title'); assert.equal(indexed.caption,''); assert.equal(indexed.date_taken,''); assert.equal(indexed.has_story,0);
  // A changed mtime must not replace local metadata with the NAS sidecar.
  fs.chmodSync(path.join(library,'family/photo.jpg'),0o644);
  fs.utimesSync(path.join(library,'family/photo.jpg'),new Date(),new Date(Date.now()+5000));
  fs.chmodSync(path.join(library,'family/photo.jpg'),0o444);
  await runIndex(undefined,{includeSubfolders:true});
  indexed=db.prepare('SELECT * FROM photos WHERE id=?').get(photo.id);
  assert.equal(indexed.title,'Local title'); assert.equal(indexed.caption,''); assert.equal(indexed.date_taken,'');
  assert.deepEqual(memberships(),originalMemberships);
  assert.deepEqual(sourceHash(),originalHash);
  fs.mkdirSync(path.join(data,'cache/thumbnails'),{recursive:true});
  fs.mkdirSync(path.join(data,'cache/previews'),{recursive:true});
  assert.ok(fs.existsSync(await generateThumbnail(path.join(library,'family/photo.jpg'),photo.id)));
  assert.ok(fs.existsSync(await generateThumbnail(path.join(library,'family/photo.tif'),'synthetic-tiff')));
  if (converter) assert.ok(fs.existsSync(await generatePreviewFromPsd(path.join(library,'family/photo.psd'),'synthetic-psd')));

  await app.close(); app=await buildApp(); app.log.level='silent';
  const detail=await request('GET',`/api/photos/${photo.id}`);
  assert.equal(detail.json().photo.title,'Local title');
  assert.deepEqual(detail.json().story,[]);
  const before=db.prepare('SELECT * FROM photos ORDER BY id').all();
  fs.renameSync(library,originalLibrary);
  fs.mkdirSync(library); // An existing empty mountpoint must still fail readiness.
  assert.equal((await request('GET','/api/health')).statusCode,200);
  assert.equal((await request('GET','/api/ready')).statusCode,503);
  assert.equal((await request('POST','/api/index',{includeSubfolders:true})).statusCode,400);
  assert.equal((await request('POST',`/api/photos/${photo.id}/story`,{content:'Must not replace an unavailable source story'})).statusCode,503);
  assert.deepEqual(db.prepare('SELECT * FROM photos ORDER BY id').all(),before);
  fs.writeFileSync(path.join(library,'.photo-viewer-library-id'),'wrong-library');
  assert.equal((await request('GET','/api/ready')).statusCode,503);
  fs.rmSync(library,{recursive:true}); fs.renameSync(originalLibrary,library);
  assert.equal((await request('GET','/api/ready')).statusCode,200);
  assert.deepEqual(sourceHash(),originalHash);
  // Disconnect after scanning starts: an absent source photo must not be deleted from the index.
  fs.chmodSync(library,0o755);fs.chmodSync(path.join(library,'family'),0o755);
  fs.renameSync(path.join(library,'family/photo.jpg'),path.join(library,'family/.temporarily-hidden-photo.jpg'));
  const interrupted=runIndex(undefined,{includeSubfolders:true});
  fs.renameSync(path.join(library,'.photo-viewer-library-id'),path.join(library,'.temporarily-hidden-library-id'));
  await assert.rejects(interrupted,/expected photo library/);
  assert.ok(db.prepare('SELECT id FROM photos WHERE id=?').get(photo.id));
  assert.deepEqual(memberships(),originalMemberships);
  fs.renameSync(path.join(library,'.temporarily-hidden-library-id'),path.join(library,'.photo-viewer-library-id'));
  fs.renameSync(path.join(library,'family/.temporarily-hidden-photo.jpg'),path.join(library,'family/photo.jpg'));
  fs.chmodSync(path.join(library,'family'),0o555);fs.chmodSync(library,0o555);

  const backup=path.join(temporary,'backup');
  await app.close(); closeDb();
  let child=spawnSync(process.execPath,['scripts/native/backup.mjs',backup],{cwd:process.cwd(),env:process.env,encoding:'utf8'});
  assert.equal(child.status,0,child.stderr);
  child=spawnSync(process.execPath,['scripts/native/verify-backup.mjs',backup],{cwd:process.cwd(),env:process.env,encoding:'utf8'});
  assert.equal(child.status,0,child.stderr);
  const Database=(await import('better-sqlite3')).default;
  const restored=new Database(path.join(backup,'photo-viewer.db'),{readonly:true});
  assert.equal(restored.prepare('SELECT title FROM photos WHERE id=?').get(photo.id).title,'Local title'); restored.close();
  assert.equal(JSON.parse(fs.readFileSync(path.join(backup,'annotations',`${photo.id}.json`),'utf8')).metadata.caption,'');
  assert.ok(fs.existsSync(path.join(backup,'annotations',`${photo.id}.story.md`)));
  console.log(`PASS: fresh DB, separate frontend/data paths, read-only originals, local metadata/story edits, explicit clears, rescans, restart, NAS readiness and offline backup/restore; JPEG/TIFF${converter ? '/PSD' : ' (PSD awaits ImageMagick)'}.`);

  if (process.argv.includes('--serve')) {
    app=await buildApp(); app.log.level='silent';
    console.log(`SYNTHETIC_BROWSER_URL=${await app.listen({port:0,host:'127.0.0.1'})}`);
    console.log(`SYNTHETIC_FIXTURE=${temporary}`);
    await new Promise(resolve=>{process.once('SIGTERM',resolve);process.once('SIGINT',resolve);});
  }
} finally {
  await app.close(); await closeExifTool(); closeDb();
  for(const root of [library,originalLibrary]) {
    if(fs.existsSync(root)){fs.chmodSync(root,0o755);if(fs.existsSync(path.join(root,'family')))fs.chmodSync(path.join(root,'family'),0o755);}
  }
  fs.rmSync(temporary,{recursive:true,force:true});
}

#!/usr/bin/env node
// Post-prune real-HTTP smoke test. All state is temporary; never loads native.env.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const temporary=fs.mkdtempSync(path.join(os.tmpdir(),'photo-viewer-install-check-'));
const library=path.join(temporary,'library');
fs.mkdirSync(library);fs.mkdirSync(path.join(temporary,'data'));
fs.writeFileSync(path.join(library,'.photo-viewer-library-id'),'installation-fixture');
Object.assign(process.env,{DATA_DIR:path.join(temporary,'data'),CLIENT_DIST_DIR:path.resolve('client/dist'),PHOTO_VIEWER_RUNTIME:'native',ANNOTATION_STORAGE:'local',SETUP_LIBRARY_PATH:library,LIBRARY_EXPECTED_ID:'installation-fixture',SESSION_SECRET:'synthetic-install-verification-secret-only'});
delete process.env.PHOTO_LIBRARY_HOST_PATH;
let app;let closeDb;
try {
  const database=await import('../../server/dist/db/connection.js');closeDb=database.closeDb;
  const {runMigrations}=await import('../../server/dist/db/migrate.js');runMigrations();
  const {buildApp}=await import('../../server/dist/app.js');
  app=await buildApp();app.log.level='silent';
  const address=await app.listen({host:'127.0.0.1',port:0});
  assert.equal((await fetch(address+'/api/health')).status,200);
  assert.equal((await fetch(address+'/api/ready')).status,200);
  const index=await (await fetch(address+'/')).text();
  assert.match(index,/<div id="root">/);
  const asset=index.match(/src="(\/assets\/[^" ]+\.js)"/);
  assert.ok(asset,'Compiled client JavaScript asset missing');
  assert.equal((await fetch(address+asset[1])).status,200);
  fs.unlinkSync(path.join(library,'.photo-viewer-library-id'));
  assert.equal((await fetch(address+'/api/ready')).status,503);
  assert.equal((await fetch(address+'/api/health')).status,200);
  const {default:sharp}=await import('sharp');
  const jpeg=await sharp({create:{width:32,height:32,channels:3,background:'#405060'}}).jpeg().toBuffer();
  assert.equal((await sharp(jpeg).metadata()).width,32);
  const pristine=path.join(temporary,'pristine-production-simulation');
  const blocked=spawnSync(process.execPath,['scripts/native/run.mjs'],{cwd:process.cwd(),env:{...process.env,DATA_DIR:pristine,LIBRARY_EXPECTED_ID:'UNCONFIGURED'},encoding:'utf8'});
  assert.notEqual(blocked.status,0);
  assert.match(blocked.stderr,/Configure the confirmed NAS library identity/);
  assert.equal(fs.existsSync(path.join(pristine,'photo-viewer.db')),false);
  console.log(JSON.stringify({postPruneHttpSmoke:'pass',clientAsset:'pass',readinessGuard:'pass',imageProcessing:'pass',unconfiguredStartupBlockedBeforeDatabase:'pass',sharp:sharp.versions.sharp,vips:sharp.versions.vips}));
} finally {
  if(app)await app.close();if(closeDb)closeDb();
  fs.rmSync(temporary,{recursive:true,force:true});
}

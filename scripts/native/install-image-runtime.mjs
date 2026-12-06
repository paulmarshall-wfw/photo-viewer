#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
const require=createRequire(import.meta.url);
const sharpRoot=path.resolve(path.dirname(require.resolve('sharp')),'..');
const sharpPackage=JSON.parse(fs.readFileSync(path.join(sharpRoot,'package.json'),'utf8'));
const directory=path.resolve(process.argv[2] || '');
const manifest=JSON.parse(fs.readFileSync(path.join(directory,'manifest.json'),'utf8'));
if (process.platform!=='linux' || process.arch!=='x64' || manifest.version!==1 || manifest.target!=='linux-x64-v1' || manifest.sharp!==sharpPackage.version) throw new Error('Native image bundle does not match this app/runtime.');
for (const [relative,digest] of Object.entries(manifest.files)) {
  const file=path.resolve(directory,relative);
  if (!file.startsWith(directory+path.sep) || createHash('sha256').update(fs.readFileSync(file)).digest('hex')!==digest) throw new Error('Native image bundle integrity check failed.');
}
const name=`sharp-linux-x64-${manifest.sharp}.node`;
const destination=path.join(sharpRoot,'src/build/Release',name);
fs.mkdirSync(path.dirname(destination),{recursive:true});
if (fs.existsSync(destination) || fs.lstatSync(path.dirname(destination)).isSymbolicLink()) throw new Error('An image build already exists; review before replacing it.');
fs.symlinkSync(path.join(directory,'sharp',name),destination);
console.log('CPU-baseline image-processing bundle integrity verified and linked.');

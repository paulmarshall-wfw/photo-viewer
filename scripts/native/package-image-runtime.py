#!/usr/bin/env python3
"""Package an isolated native libvips/Sharp build with its non-glibc dependencies."""
from pathlib import Path
import hashlib, json, re, shutil, subprocess, tarfile

name = 'sharp-0.35.6-vips-8.18.8-x64-v1'
out = Path('/out'); root = Path('/tmp') / name
(root / 'lib').mkdir(parents=True)
(root / 'sharp').mkdir()
addon = Path('/work/node_modules/sharp/src/build/Release/sharp-linux-x64-0.35.6.node')
shutil.copy2(addon, root / 'sharp' / addon.name)
listing = subprocess.check_output(['ldd', str(addon)], text=True)
excluded = {'libc.so.6', 'libm.so.6', 'libpthread.so.0', 'libdl.so.2', 'librt.so.1', 'ld-linux-x86-64.so.2'}
for line in listing.splitlines():
    match = re.search(r'\s*(\S+)\s+=>\s+(/\S+)', line)
    if match and match.group(1) not in excluded:
        shutil.copy2(match.group(2), root / 'lib' / match.group(1))
if 'not found' in listing: raise RuntimeError('Unresolved native runtime dependency')
for source in Path('/usr/share/doc').glob('*/copyright'):
    destination = root / 'licenses' / source.parent.name / 'copyright'
    destination.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(source, destination)
for package, source in [('sharp', Path('/work/node_modules/sharp/LICENSE')), ('libvips', Path('/tmp/vips-8.18.8/LICENSE'))]:
    destination = root / 'licenses' / package / source.name
    destination.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(source, destination)
(root / 'builder-packages.txt').write_text(subprocess.check_output(['dpkg-query', '-W'], text=True))
shutil.copy2('/work/package-lock.json', root / 'builder-package-lock.json')
files = {str(p.relative_to(root)): hashlib.sha256(p.read_bytes()).hexdigest() for p in root.rglob('*') if p.is_file()}
manifest = {
    'version': 1, 'target': 'linux-x64-v1', 'sharp': '0.35.6', 'vips': '8.18.8',
    'compilerFlags': '-O2 -march=x86-64 -mtune=generic', 'simdOptimizers': 'disabled',
    'libvipsSourceSha256': hashlib.sha256(Path('/tmp/vips-8.18.8.tar.xz').read_bytes()).hexdigest(),
    'nodeArchiveSha256': hashlib.sha256(Path('/tmp/node-v24.22.2-linux-x64.tar.xz').read_bytes()).hexdigest(),
    'files': files,
}
(root / 'manifest.json').write_text(json.dumps(manifest, indent=2))
out.mkdir()
archive = out / (name + '.tar.gz')
with tarfile.open(archive, 'w:gz') as bundle: bundle.add(root, arcname=name)
archive.with_suffix('.gz.sha256').write_text(hashlib.sha256(archive.read_bytes()).hexdigest() + '  ' + archive.name + '\n')

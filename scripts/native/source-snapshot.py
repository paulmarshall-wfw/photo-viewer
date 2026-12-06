#!/usr/bin/env python3
"""Stage an allowlisted private source snapshot; never include local app data/secrets."""
from pathlib import Path
import hashlib, io, json, subprocess, tarfile

root = Path(__file__).resolve().parents[2]
version = (root / 'VERSION').read_text().strip()
names = [
    'README.md', 'VERSION', 'package.json', 'package-lock.json', 'tsconfig.base.json',
    'client/package.json', 'client/tsconfig.json', 'client/tsconfig.node.json', 'client/vite.config.ts', 'client/index.html',
    'server/package.json', 'server/tsconfig.json', 'packages/shared/package.json', 'packages/shared/tsconfig.json',
    'scripts/create-admin.mjs', 'scripts/test-native.mjs', 'scripts/test-library-relocation.mjs', 'scripts/test-accounts.mjs',
    'docs/plans/ubuntu-native-installation.md', 'docs/operations/ubuntu-native.md', 'docs/library-relocation.md',
]
files = {root / name for name in names if (root / name).is_file()}
for name in ['client/src', 'client/public', 'server/src', 'packages/shared/src', 'scripts/native']:
    files.update(p for p in (root / name).rglob('*') if p.is_file() and not p.is_symlink() and '__pycache__' not in p.parts)
checksums = {str(p.relative_to(root)): hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(files)}
commit = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=root, text=True).strip()
dirty = bool(subprocess.check_output(['git', 'status', '--porcelain'], cwd=root, text=True).strip())
trace = json.dumps({'version': version, 'gitCommit': commit, 'workingTreeDirty': dirty, 'files': checksums}, indent=2).encode()
output = root / 'dist/native' / f'photo-viewer-{version}-source.tar.gz'
output.parent.mkdir(parents=True, exist_ok=True)
with tarfile.open(output, 'w:gz') as bundle:
    for file in sorted(files): bundle.add(file, arcname=str(file.relative_to(root)), recursive=False)
    info = tarfile.TarInfo('source-trace.json'); info.size = len(trace); info.mode = 0o644
    bundle.addfile(info, io.BytesIO(trace))
digest = hashlib.sha256(output.read_bytes()).hexdigest()
output.with_suffix(output.suffix + '.sha256').write_text(f'{digest}  {output.name}\n')
print(json.dumps({'archive': str(output), 'sha256': digest, 'fileCount': len(files)}))

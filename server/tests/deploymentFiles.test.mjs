import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {mkdtempSync, mkdirSync, writeFileSync, rmSync, copyFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {inspectRepository, prohibitedRepositoryFile} from '../../scripts/repository-check.mjs';
import {resolveUploadsRoot} from '../uploadsConfig.ts';

test('repository preflight catches an already tracked credential despite .gitignore', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'm2m-git-test-'));
  try {
    execFileSync('git', ['init', '--quiet', '--template=', root]);
    writeFileSync(path.join(root, '.gitignore'), '.env*\nnode_modules/\n');
    writeFileSync(path.join(root, '.env'), 'DISPOSABLE_FIXTURE=not-a-real-secret\n');
    mkdirSync(path.join(root, 'node_modules'));
    writeFileSync(path.join(root, 'node_modules', 'ignored.js'), '');
    execFileSync('git', ['-C', root, 'add', '--force', '.env']);
    const result = inspectRepository(root);
    assert.ok(result.problems.includes('Exclude private/generated/archive file: .env'));
    assert.equal(result.files, 2);
    for (const file of ['.env.gateway', 'backend/uploads/rx.pdf', '.aistudio/run.json', 'dist/index.html', 'internal/archives/source.zip']) {
      assert.equal(prohibitedRepositoryFile(file), true, file);
    }
    for (const file of ['.env.example', 'database/schema.sql', 'database/migrations/020_vitals_precision.sql', 'frontend/public/assets/aistudio/nurse.png', 'package-lock.json']) {
      assert.equal(prohibitedRepositoryFile(file), false, file);
    }
  } finally { rmSync(root, {recursive: true, force: true}); }
});

test('public asset check rejects source archives and environment files', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'm2m-assets-test-'));
  try {
    for (const dir of ['frontend/public', 'frontend/dist', 'dist']) mkdirSync(path.join(root, dir), {recursive: true});
    const script = path.join(root, 'check-assets.mjs');
    copyFileSync(fileURLToPath(new URL('../../scripts/check-assets.mjs', import.meta.url)), script);
    assert.equal(spawnSync(process.execPath, [script], {cwd: root}).status, 0);
    for (const file of ['source.zip', '.env.gateway', 'backup.sql.gz']) {
      const unsafe = path.join(root, 'frontend/public', file);
      writeFileSync(unsafe, 'disposable test fixture');
      assert.notEqual(spawnSync(process.execPath, [script], {cwd: root}).status, 0, file);
      rmSync(unsafe);
    }
  } finally { rmSync(root, {recursive: true, force: true}); }
});

test('private uploads support persistent storage outside managed releases', () => {
  const release = '/home/account/domains/map2medic.com/hbuilds/versions/build/nodejs';
  const storage = '/home/account/map2medic-private/uploads';
  assert.equal(resolveUploadsRoot(release), path.join(release, 'backend/uploads'));
  assert.equal(resolveUploadsRoot(release, storage), storage);
  for (const invalid of ['relative/uploads', release, `${release}/frontend/public/uploads`, '/']) {
    assert.throws(() => resolveUploadsRoot(release, invalid));
  }
});

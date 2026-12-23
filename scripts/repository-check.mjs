import {execFileSync} from 'node:child_process';
import {lstatSync, mkdtempSync, rmSync, existsSync, realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

export function prohibitedRepositoryFile(file) {
  return /(^|\/)(node_modules|dist|dist-server|build|coverage|\.aistudio|\.antigravity|\.checkpoints|\.vscode)(\/|$)/.test(file)
    || /^backend\/uploads(\/|$)/.test(file)
    || /^e2e\/(test-results|playwright-report)(\/|$)/.test(file)
    || /(^|\/)\.env[^/]*$/.test(file) && path.posix.basename(file) !== '.env.example'
    || /(^|\/)(archives|backups)(\/|$)/.test(file)
    || /\.(pem|key|p12|pfx|zip|tar|gz|tgz|7z|rar|dump|sqlite3?|bak)$/i.test(file)
    || /_(dump|backup)\.sql$/i.test(file);
}

export function inspectRepository(root) {
  root = realpathSync(root);
  let temporary;
  let gitArgs;
  const git = args => execFileSync('git', ['-c', 'core.excludesFile=/dev/null', ...args], {
    cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024,
  });
  try {
    let top;
    try { top = git(['rev-parse', '--show-toplevel']).trim(); } catch { /* Not initialized yet. */ }
    if (top && realpathSync(top) !== root) throw Error('Run this check inside a separate Map2Medic repository, not a parent project repository.');
    if (top) gitArgs = [];
    else {
      // Respect .gitignore without initializing or staging anything in the user's project.
      temporary = mkdtempSync(path.join(tmpdir(), 'map2medic-repo-check-'));
      git(['init', '--quiet', '--template=', temporary]);
      gitArgs = [`--git-dir=${path.join(temporary, '.git')}`, `--work-tree=${root}`];
    }
    const files = [...new Set(git([...gitArgs, 'ls-files', '--cached', '--others', '--exclude-standard', '-z']).split('\0').filter(Boolean))];
    const problems = [];
    let bytes = 0;
    const sizes = [];
    for (const file of files) {
      if (prohibitedRepositoryFile(file)) problems.push(`Exclude private/generated/archive file: ${file}`);
      const full = path.join(root, file);
      if (!existsSync(full)) { problems.push(`Tracked file is missing; review its deletion: ${file}`); continue; }
      const stat = lstatSync(full);
      if (stat.isSymbolicLink()) { problems.push(`Review symbolic link before publishing: ${file}`); continue; }
      bytes += stat.size;
      sizes.push({file, bytes: stat.size});
      if (stat.size >= 100 * 1024 * 1024) problems.push(`File is too large for a normal GitHub push: ${file}`);
    }
    for (const required of ['.gitignore', '.env.example', 'package.json', 'package-lock.json', 'server.ts', 'server.js',
      'frontend/package.json', 'frontend/vite.config.ts', 'database/schema.sql',
      'server/migrationManifest.ts', 'scripts/migration-manifest.mjs', 'skills.md']) {
      if (!files.includes(required)) problems.push(`Required source/configuration missing from Git candidates: ${required}`);
    }
    return {files: files.length, bytes, largest: sizes.sort((a, b) => b.bytes - a.bytes).slice(0, 5), problems};
  } finally {
    if (temporary) rmSync(temporary, {recursive: true, force: true});
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    const result = inspectRepository(root);
    console.log(`Git candidates: ${result.files} files, ${(result.bytes / 1024 / 1024).toFixed(1)} MiB (uncompressed; dependencies and builds stay local).`);
    for (const item of result.largest) console.log(`  ${(item.bytes / 1024 / 1024).toFixed(2)} MiB  ${item.file}`);
    if (result.problems.length) throw Error(result.problems.join('\n'));
    console.log('Repository file checks passed. This checks filenames and sizes, not secret values or Git history.');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

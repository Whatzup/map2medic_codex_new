import path from 'node:path';

export function resolveUploadsRoot(projectRoot: string, configured?: string): string {
  if (!configured?.trim()) return path.join(projectRoot, 'backend', 'uploads');
  const value = configured.trim();
  if (!path.isAbsolute(value)) throw Error('UPLOADS_ROOT must be an absolute private storage path');
  const resolved = path.resolve(value);
  // A custom directory must survive release replacement and cannot be public source assets.
  const relative = path.relative(projectRoot, resolved);
  if (relative === '' || !relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative)) {
    throw Error('UPLOADS_ROOT must be outside the application release directory');
  }
  if (resolved === path.parse(resolved).root) throw Error('UPLOADS_ROOT cannot be a filesystem root');
  return resolved;
}

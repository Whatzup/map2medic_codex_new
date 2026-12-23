import { queryOne, withConnection } from '../db.ts';
import type { AuthUser } from '../middleware/rbac.ts';

export function matchesFile(bytes: Buffer, ext: string) {
  const magic: Record<string, string> = {
    '.pdf': '255044462d',
    '.png': '89504e470d0a1a0a',
    '.jpg': 'ffd8ff',
    '.jpeg': 'ffd8ff',
  };
  if (ext === '.webp')
    return bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP';
  return Boolean(magic[ext]) && bytes.subarray(0, magic[ext].length / 2).toString('hex') === magic[ext];
}

export async function canReadFile(user: AuthUser, group: string, url: string) {
  if (group === 'credentials' && user.role === 'provider')
    return withConnection((c) =>
      queryOne(
        c,
        `SELECT pc.provider_id FROM provider_credentials pc JOIN providers p ON p.id=pc.provider_id
    WHERE p.user_id=? AND ? IN (pc.license_doc_url,pc.gov_id_doc_url,pc.police_doc_url) LIMIT 1`,
        [user.uid, url],
      ),
    );
  if (group === 'prescriptions' && user.role === 'patient')
    return withConnection((c) =>
      queryOne(
        c,
        `SELECT r.id FROM prescriptions r JOIN patients p ON r.patient_id=p.id
    WHERE p.user_id=? AND r.file_url=? LIMIT 1`,
        [user.uid, url],
      ),
    );
  return null;
}

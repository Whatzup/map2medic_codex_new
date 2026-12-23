// Manual operator command or explicitly opted-in staging startup.
import {validateProductionConfig} from '../server/productionConfig.ts';
import {expectedMigrations} from '../server/migrationManifest.ts';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import mysql from 'mysql2/promise';
import { MYSQL_CONFIG } from '../server/config.ts';
import { ensureAuthSchema } from '../server/baseline/authSchema.ts';
import { ensureAdminSchema } from '../server/baseline/adminSchema.ts';
import { closePool } from '../server/db.ts';

const automatic = process.argv.includes('--automatic');
if (automatic) {
  if (process.env.MIGRATION_ENV !== 'staging' || process.argv.includes('--initialize') ||
      process.env.M2M_LOCAL_DB === '1' || !process.env.MIGRATION_USER) {
    throw Error('Automatic migrations require staging, an explicit MIGRATION_USER and an initialized database');
  }
  validateProductionConfig({...process.env,NODE_ENV:'production'});
  if (!['localhost','127.0.0.1','::1'].includes(MYSQL_CONFIG.host) && !MYSQL_CONFIG.ssl)
    throw Error('Automatic migrations require verified TLS for a remote database');
}
const expected = process.env.MIGRATION_TARGET;
if(process.env.MIGRATION_USER && process.env.MIGRATION_USER!==MYSQL_CONFIG.user)
  throw Error('Unexpected migration account');
if (
  !expected ||
  expected !== MYSQL_CONFIG.host + ':' + MYSQL_CONFIG.port + '/' + MYSQL_CONFIG.database ||
  !['test', 'staging'].includes(process.env.MIGRATION_ENV)
)
  throw Error('Explicit staging or disposable migration target required');
const db = await mysql.createConnection({ ...MYSQL_CONFIG, multipleStatements: true });
try {
  const [[lock]] = await db.query("SELECT GET_LOCK('map2medic_migrate',10) AS acquired");
  if (lock.acquired !== 1) throw Error('Migration already running');
  if (automatic) {
    // Refuse uninitialized, out-of-order or newer schemas before any writes.
    const [tables] = await db.query("SHOW TABLES LIKE 'schema_migrations'");
    if (!tables.length) throw Error('Missing schema_migrations. Initialize or baseline the staging DB manually first.');
    const [history] = await db.query('SELECT name,digest FROM schema_migrations ORDER BY name');
    const manifest = Object.entries(expectedMigrations);
    if (!history.length || history.some(({name,digest},i) =>
        manifest[i]?.[0] !== name || manifest[i]?.[1] !== digest))
      throw Error('Staging migration history is empty or incompatible with this release');
    console.log('Staging migrations pending:',manifest.length-history.length);
  }
  if (process.argv.includes('--initialize')) {
    const [tables] = await db.query('SHOW TABLES');
    if (tables.length) throw Error('Initialization requires an empty target');
    await db.query(readFileSync('database/schema.sql', 'utf8'));
  }
  if (!automatic) await db.query(
    'CREATE TABLE IF NOT EXISTS schema_migrations (name VARCHAR(150) PRIMARY KEY, digest CHAR(64) NOT NULL, applied_at DATETIME DEFAULT CURRENT_TIMESTAMP)',
  );
  const run = async (name, body, fn) => {
    const digest = createHash('sha256').update(body).digest('hex');
    const [rows] = await db.execute('SELECT digest FROM schema_migrations WHERE name=?', [name]);
    if (rows.length) {
      if (rows[0].digest !== digest) throw Error('Previously applied migration changed: ' + name);
      return;
    }
    await fn();
    await db.execute('INSERT INTO schema_migrations (name,digest) VALUES (?,?)', [name, digest]);
    console.log('Applied', name);
  };
  await run(
    '000_existing_schema',
    ['auth', 'admin'].map((n) => readFileSync('server/baseline/' + n + 'Schema.ts', 'utf8')).join('\n'),
    async () => {
      await ensureAuthSchema(true);
      await ensureAdminSchema(true);
    },
  );
  for (const name of readdirSync('database/migrations')
    .filter((n) => n.endsWith('.sql'))
    .sort()) {
    const body = readFileSync('database/migrations/' + name, 'utf8');
    await run(name, body, async () => {
      // MySQL DDL commits before the migration-history insert. On replay verify
      // the exact column shape before recording the original, unchanged digest.
      if(name==='005_consultation_notes.sql'){
        const [rows]=await db.query(`SELECT DATA_TYPE, IS_NULLABLE FROM information_schema.columns
          WHERE table_schema=DATABASE() AND table_name='teleconsult_sessions' AND column_name='prescription_notes'`);
        if(rows.length){
          if(rows[0].DATA_TYPE!=='text'||rows[0].IS_NULLABLE!=='YES') throw Error('Unexpected prescription_notes definition');
          return;
        }
      }
      await db.query(body);
    });
  }
} finally {
  await db.end();
  await closePool();
}

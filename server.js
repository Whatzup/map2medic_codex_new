import fs from 'fs';
import dotenv from 'dotenv';
import {execFileSync} from 'node:child_process';
import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';

process.env.MAP2MEDIC_PROD = '1';
process.env.NODE_ENV = 'production';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const identityFile = path.join(currentDir,'dist-server','BUILD_ID');
if (fs.existsSync(identityFile)) process.env.BUILD_ID = fs.readFileSync(identityFile,'utf8').trim();
const compiledCjs = path.join(currentDir, 'dist-server', 'server.cjs');

if (fs.existsSync(compiledCjs)) {
  // hPanel can launch this entry directly, bypassing npm lifecycle hooks.
  dotenv.config({path:path.join(currentDir,'.env'),override:false,quiet:true});
  const auto=(process.env.AUTO_MIGRATE || 'false').trim().toLowerCase();
  if(!['true','false'].includes(auto)) throw Error('AUTO_MIGRATE must be true or false');
  if(auto==='true'){
    const run=(...args)=>execFileSync(process.execPath,args,{cwd:currentDir,stdio:'inherit'});
    const check='dist-server/scripts/release-check.cjs';
    if(!fs.existsSync(path.join(currentDir,check))) throw Error('Missing compiled database verification script');
    run('scripts/migration-manifest.mjs','--check');
    run('--import','tsx','scripts/migrate.mjs','--automatic');
    run(check);
  }
  const require = createRequire(import.meta.url);
  require('./dist-server/server.cjs');
} else {
  throw new Error('Missing compiled Express bundle. Run npm run build first.');
}

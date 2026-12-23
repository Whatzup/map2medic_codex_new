import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';

const env={
  PATH:process.env.PATH, NODE_ENV:'production', MIGRATION_ENV:'staging',
  MYSQL_HOST:'127.0.0.1', MYSQL_PORT:'1', MYSQL_DATABASE:'migration_test',
  MYSQL_USER:'migration_test', MIGRATION_USER:'migration_test',
  MIGRATION_TARGET:'127.0.0.1:1/migration_test', APP_URL:'https://staging.example',
  JWT_SECRET:'a'.repeat(40), ADMIN_JWT_SECRET:'b'.repeat(40)
};
for (const [name,overrides,extra,message] of [
  ['production target',{MIGRATION_ENV:'production'},[],/require staging/],
  ['automatic initialization',{},['--initialize'],/require staging/],
  ['incorrect account',{MIGRATION_USER:'other'},[],/Unexpected migration account/],
  ['incorrect target',{MIGRATION_TARGET:'127.0.0.1:1/other'},[],/Explicit staging/],
  ['missing account',{MIGRATION_USER:''},[],/explicit MIGRATION_USER/]
]) {
  test('Automatic migrations reject '+name+' before connecting',()=>{
    const result=spawnSync(process.execPath,['--import','tsx','scripts/migrate.mjs','--automatic',...extra],
      {env:{...env,...overrides},encoding:'utf8',timeout:10000});
    assert.equal(result.status,1);
    assert.match(result.stderr,message);
  });
}

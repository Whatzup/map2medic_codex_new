import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { setTimeout as wait } from 'node:timers/promises';
import {mkdtempSync, existsSync, writeFileSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
const privateStorage = mkdtempSync(path.join(tmpdir(), 'm2m-smoke-uploads-'));
const port = String(41000 + Math.floor(Math.random() * 6000));
const env = {
  ...process.env,
  UPLOADS_ROOT: privateStorage,
  PORT: port,APP_URL:'https://approved.example',JWT_SECRET:'synthetic-user-secret-123456789012345',ADMIN_JWT_SECRET:'synthetic-admin-secret-12345678901234',
  BUILD_ID: 'synthetic',
  ALLOWED_ORIGINS: 'https://approved.example',
  DATABASE_URL: 'mysql://fixture:fixture@127.0.0.1:1/m2m_test',
  MYSQL_HOST: '127.0.0.1',
  MYSQL_PORT: '1',
  MYSQL_DATABASE: 'm2m_test',
  RAZORPAY_KEY_ID: 'rzp_test_fixture',
  RAZORPAY_KEY_SECRET: 'fake',
  RAZORPAY_WEBHOOK_SECRET: 'fixture',
};
try {
for (let run = 0; run < 2; run++) {
  const proc = spawn(process.execPath, ['server.js'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  const exited = once(proc, 'exit');
  let output = '';
  proc.stderr.on('data', (b) => {
    output += b;
  });
  proc.stdout.resume();
  const get = (path, options) =>
    fetch('http://127.0.0.1:' + port + path, { ...options, signal: AbortSignal.timeout(4000) });
  try {
    for (let i = 0; i < 80; i++) {
      if (proc.exitCode !== null) throw new Error(output.slice(-500));
      try {
        if ((await get('/api/health')).ok) break;
      } catch {}
      await wait(100);
    }
    const trusted = await get('/api/health', { headers: {Origin:'https://approved.example'} });
    assert.equal(trusted.headers.get('access-control-allow-origin'), 'https://approved.example');
    const denied = await get('/api/health', { headers: {Origin:'https://unknown.example'} });
    assert.equal(denied.status,403);
    assert.equal(denied.headers.get('access-control-allow-origin'),null);
    for (const prefix of ['/api', '/api/v1']) {
      const health = await (await get(prefix + '/health')).json();
      assert.equal(health.buildId, 'synthetic');
      assert.equal(health.runtime, 'express');
      assert.equal((await get(prefix + '/ready')).status, 503);
      assert.equal((await get(prefix + '/bookings')).status, 401);
      for(const path of ['/bookings/demo/prescriptions','/bookings/demo/prescriptions/rx/file','/bookings/demo/vitals'])assert.equal((await get(prefix+path)).status,401);
      assert.equal((await get(prefix+'/bookings/demo/vitals',{method:'PUT',headers:{'content-type':'application/json'},body:'{}'})).status,401);
      assert.equal((await get(prefix + '/checkout/pending', {method:'POST'})).status,401);
      assert.equal((await get(prefix + '/checkout/drafts')).status,401);
      assert.equal((await get(prefix + '/checkout/resume',{method:'POST'})).status,401);
      assert.equal(
        (
          await get(prefix + '/payments/webhook', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: '{}',
          })
        ).status,
        400,
      );
    }
    assert.equal((await get('/api/admin/payments/reconciliation')).status, 401);
    assert.equal((await get('/api/providers/other/payouts')).status, 401);
    assert.equal((await get('/api/providers/other/schedules')).status, 401);
    for (const path of ['vitals','payouts','schedules','bookings/demo/start-service','bookings/demo/verify-checkout-otp'])
      assert.equal((await get('/api/' + path, { method: 'POST' })).status, 401, path);
    assert.equal((await get('/api/admin/clean-db', { method: 'POST' })).status, 404);
    assert.equal((await get('/uploads/prescriptions/fixture.pdf')).status, 401);
    assert.ok(existsSync(path.join(privateStorage, 'prescriptions')));
    assert.ok(existsSync(path.join(privateStorage, 'credentials')));
    const marker = path.join(privateStorage, 'prescriptions', 'restart-fixture.txt');
    if (run === 0) writeFileSync(marker, 'synthetic storage restart check');
    else assert.equal(readFileSync(marker, 'utf8'), 'synthetic storage restart check');
    assert.equal((await get('/uploads/prescriptions/restart-fixture.txt')).status, 401);
    assert.equal((await get('/downloads/Map2Medic_Kanban_Tasks.xlsx')).status,404);
    assert.equal((await get('/downloads/Map2Medic_Kanban_Tasks_Latest.csv')).status,404);
    assert.equal((await get('/api/no-route')).status, 404);
    for (const page of ['/', '/admin', '/home'])
      assert.match((await get(page)).headers.get('content-type') || '', /text\/html/);
    console.log('Isolated HTTP smoke passed, start', run + 1);
  } finally {
    proc.kill('SIGTERM');
    await exited;
  }
}
} finally {
  rmSync(privateStorage, {recursive: true, force: true});
}

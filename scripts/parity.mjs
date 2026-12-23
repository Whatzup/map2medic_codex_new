import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { parse } from '@babel/parser';

const baseline = JSON.parse(readFileSync(new URL('./route-baseline.json', import.meta.url)));
const expected = new Set(baseline.map(row => row.key));
if (expected.size < 233 || expected.size !== baseline.length ||
    baseline.filter(row => row.legacy).length !== 214) throw Error('Invalid retirement baseline');

const routes = new Map();
for (const name of readdirSync('server/routes').filter(name => name.endsWith('.ts'))) {
  const file = 'server/routes/' + name;
  const source = parse(readFileSync(file, 'utf8'), {sourceType:'module', plugins:['typescript']});
  const prefix = name === 'admin.ts' ? '/api/admin' : '';
  function visit(node) {
    if (!node?.type) return;
    if (node.type === 'CallExpression' && node.callee.object?.name === 'router' &&
        /^(get|post|put|patch|delete)$/.test(node.callee.property?.name)) {
      const arg = node.arguments[0];
      for (const path of arg?.elements ?? [arg]) {
        if (path?.type !== 'StringLiteral') continue;
        const key = node.callee.property.name.toUpperCase() + ' ' + prefix + path.value.replace(/:\w+/g, ':id');
        routes.set(key, file + ':' + node.loc.start.line);
      }
    }
    for (const child of Object.values(node)) {
      if (Array.isArray(child)) child.forEach(visit);
      else if (typeof child === 'object') visit(child);
    }
  }
  visit(source.program);
}
const current = [
  ...baseline,
  ...['POST /api/checkout/pending','POST /api/v1/checkout/pending',
     'GET /api/checkout/drafts','GET /api/v1/checkout/drafts',
     'POST /api/checkout/resume','POST /api/v1/checkout/resume',
     'GET /api/admin/payments/actions','GET /api/admin/operations','POST /api/admin/payments/refunds',
     'POST /api/admin/payments/remittances','POST /api/admin/payments/reconcile-order',
     'GET /api/packages','POST /api/packages/purchase','POST /api/packages/:id/redeem',
     'GET /api/support/cases','POST /api/support/cases','GET /api/support/cases/:id',
     'GET /api/admin/support/cases','GET /api/admin/support/cases/:id','PATCH /api/admin/support/cases/:id',
     'GET /api/admin/safety/roster','POST /api/admin/safety/roster','PATCH /api/admin/safety/escalations/:id',
     'GET /api/admin/operations/jobs','GET /api/admin/payments/checkout-refunds',
     'POST /api/admin/safety/escalations/:id/resolve',
     'GET /api/bookings/:id/prescriptions','GET /api/v1/bookings/:id/prescriptions',
     'GET /api/bookings/:id/vitals','GET /api/v1/bookings/:id/vitals',
     'PUT /api/bookings/:id/vitals','PUT /api/v1/bookings/:id/vitals',
     'GET /api/bookings/:id/prescriptions/:id/file','GET /api/v1/bookings/:id/prescriptions/:id/file'].map(key=>({key,legacy:false})),
];
const missing = current.filter(row => !routes.has(row.key));
console.log({ declared: routes.size, required: current.length, missing });
if (missing.length) process.exitCode = 1;
else if (!process.argv.includes('--check')) {
  writeFileSync('BACKEND_PARITY_AUDIT.md', [
    '# Express route coverage', '',
    'Run node scripts/parity.mjs to refresh. The frozen baseline covers 214 legacy operations and 19 additional Express operations. Additional current operations are checked separately. Parameter names are normalized. Literal declarations alone cannot verify mounting, access rules, payloads or socket behavior.', '',
    '| Operation | Express declaration | In legacy API |', '|---|---|---|',
    ...current.map(row => '| ' + row.key + ' | ' + routes.get(row.key) + ' | ' + (row.legacy ? 'Yes' : 'No') + ' |'), ''
  ].join('\n'));
}

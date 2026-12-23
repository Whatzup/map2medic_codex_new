#!/usr/bin/env bash
# Run inside a fresh releases/<commit>-<run> directory on the systemd host.
set -euo pipefail
cd "$(dirname "$0")/.."
release=$(pwd -P)
root=$(dirname "$(dirname "$release")")
[[ $(basename "$(dirname "$release")") == releases ]]
[[ "$BUILD_ID" =~ ^[a-f0-9]{40}$ && $(cat dist-server/BUILD_ID) == "$BUILD_ID" ]]
[[ -L "$root/current" && -f "$root/shared/.env" && -d "$root/shared/uploads" ]]
exec 9>"$root/deploy.lock"
flock -n 9
previous=$(readlink -f "$root/current")
[[ "$previous" != "$release" && -f "$previous/server.js" ]]
previous_id=$(cat "$previous/dist-server/BUILD_ID")
[[ "$previous_id" =~ ^[a-f0-9]{40}$ ]]
systemctl cat map2medic.service | grep -F "ExecStart=/usr/bin/node $root/current/server.js" >/dev/null
test -f frontend/dist/index.html
test -f frontend/dist/admin.html
mkdir backend
ln -s "$root/shared/uploads" backend/uploads
ln -s "$root/shared/.env" .env
npm ci --omit=dev --legacy-peer-deps --no-audit --no-fund
NODE_ENV=production node dist-server/scripts/release-check.cjs

probe() {
  local revision=$1
  for attempt in {1..10}; do
    if EXPECTED="$revision" node --input-type=module - <<'JS'
async function check(base,prefix,path) {
  const r=await fetch(base+prefix+path,{signal:AbortSignal.timeout(4000),redirect:'error'});
  if(!r.ok) throw Error('Probe failed: '+r.status);
  const data=await r.json();
  if(path==='/health' ? data.runtime!=='express'||data.buildId!==process.env.EXPECTED : data.isDbAvailable!==true)
    throw Error('Unexpected release or database unavailable');
}
await Promise.all(['http://127.0.0.1:8001','https://map2medic.com'].flatMap(base=>
  ['/api','/api/v1'].flatMap(prefix=>['/health','/ready'].map(path=>check(base,prefix,path)))));
JS
    then return 0; fi
    sleep 2
  done
  return 1
}
activate() {
  ln -s "$1" "$root/.current-$$" && mv -Tf "$root/.current-$$" "$root/current"
}
rollback() {
  trap - EXIT
  echo 'Restoring previous application release' >&2
  if ! activate "$previous" || ! systemctl restart map2medic.service || ! probe "$previous_id"; then
    echo 'Rollback verification failed. Operator intervention required.' >&2
  fi
  exit 1
}
activate "$release"
trap rollback EXIT
systemctl restart map2medic.service
probe "$BUILD_ID"
trap - EXIT

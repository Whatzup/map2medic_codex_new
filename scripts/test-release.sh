#!/usr/bin/env bash
# Local simulation only. Never connect to the host or replace a real service.
set -euo pipefail
sandbox=$(mktemp -d)
trap 'rm -rf "$sandbox"' EXIT
export ROOT=$(cd "$sandbox" && pwd -P)
export BUILD_ID=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
export PREVIOUS=bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb
mkdir -p "$ROOT/shared/uploads" "$ROOT/releases/old/dist-server" "$ROOT/bin"
touch "$ROOT/shared/.env" "$ROOT/releases/old/server.js"
echo "$PREVIOUS" > "$ROOT/releases/old/dist-server/BUILD_ID"
ln -s "$ROOT/releases/old" "$ROOT/current"
cat > "$ROOT/bin/systemctl" <<'EOF'
#!/bin/bash
if [[ $1 == cat ]]; then echo "ExecStart=/usr/bin/node $ROOT/current/server.js"; else echo restart >> "$ROOT/restarts"; fi
EOF
cat > "$ROOT/bin/node" <<'EOF'
#!/bin/bash
if [[ $1 == --input-type=module ]]; then
  cat >/dev/null
  [[ $(cat "$ROOT/current/dist-server/BUILD_ID") == "$EXPECTED" ]] || exit 1
  [[ "$EXPECTED" == "$PREVIOUS" || "$CASE" == success ]]
fi
EOF
for stub in npm flock sleep; do printf '#!/bin/bash\nexit 0\n' > "$ROOT/bin/$stub"; done
if [[ $(uname) == Darwin ]]; then
  printf '#!/bin/bash\n/usr/bin/perl -e '\''rename $ARGV[0],$ARGV[1] or die $!'\'' "$2" "$3"\n' > "$ROOT/bin/mv"
fi
chmod +x "$ROOT"/bin/*
export PATH="$ROOT/bin:$PATH"
for CASE in failure success; do
  export CASE
  d="$ROOT/releases/$CASE"
  mkdir -p "$d/frontend/dist" "$d/dist-server" "$d/deploy"
  touch "$d/frontend/dist/index.html" "$d/frontend/dist/admin.html" "$d/server.js"
  echo "$BUILD_ID" > "$d/dist-server/BUILD_ID"
  cp deploy/hostinger_deploy.sh "$d/deploy/"
  if bash "$d/deploy/hostinger_deploy.sh"; then
    [[ "$CASE" == success && $(readlink "$ROOT/current") == "$d" ]]
  else
    [[ "$CASE" == failure && $(readlink "$ROOT/current") == "$ROOT/releases/old" ]]
  fi
done
[[ $(wc -l < "$ROOT/restarts") -eq 3 ]]
echo 'Simulated failed promotion, rollback and successful promotion passed'

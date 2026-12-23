#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
file=.env.mysql-local
if [[ ! -e "$file" ]]; then
  (set -C; printf 'LOCAL_ROOT=%s\nLOCAL_PASS=%s\n' "$(openssl rand -hex 32)" "$(openssl rand -hex 32)" > "$file")
fi
readkey() {
  local value
  value=$(sed -n "s/^$1=//p" "$file")
  [[ "$value" =~ ^[a-f0-9]{64}$ ]] || exit 1
  printf '%s' "$value"
}
unset LOCAL_ROOT LOCAL_PASS
LOCAL_ROOT=$(readkey LOCAL_ROOT)
LOCAL_PASS=$(readkey LOCAL_PASS)
compose() {
  LOCAL_ROOT="$LOCAL_ROOT" LOCAL_PASS="$LOCAL_PASS" docker --context desktop-linux compose --env-file "$file" -f compose.local.yaml "$@"
}
export M2M_LOCAL_DB=1 MYSQL_HOST=127.0.0.1 MYSQL_PORT=3307 MYSQL_DATABASE=map2medic_dev MYSQL_USER=map2medic_dev
export MYSQL_PASSWORD="$LOCAL_PASS" DATABASE_URL='' NODE_ENV=development ENVIRONMENT=development
export MIGRATION_USER=map2medic_dev MIGRATION_ENV=staging MIGRATION_TARGET=127.0.0.1:3307/map2medic_dev
sql() {
  compose exec -T mysql sh -c 'MYSQL_PWD="$MYSQL_PASSWORD" mysql -N -B -u"$MYSQL_USER" "$MYSQL_DATABASE"' <<< "$1"
}
case "${1:-setup}" in
  dev)
    unset MIGRATION_ENV MIGRATION_TARGET
    export APP_URL=http://127.0.0.1:3000
    local_node() {
      env -i PATH="$PATH" HOME="$HOME" M2M_LOCAL_DB=1 MYSQL_HOST="$MYSQL_HOST" MYSQL_PORT="$MYSQL_PORT" \
        MYSQL_DATABASE="$MYSQL_DATABASE" MYSQL_USER="$MYSQL_USER" MYSQL_PASSWORD="$MYSQL_PASSWORD" \
        NODE_ENV=development ENVIRONMENT=development PORT=3000 APP_URL="$APP_URL" ALLOWED_ORIGINS="$APP_URL,http://localhost:3000" \
        CLINICAL_HELPLINE_NUMBER="${CLINICAL_HELPLINE_NUMBER:-}" \
        JWT_SECRET="$(openssl rand -hex 32)" ADMIN_JWT_SECRET="$(openssl rand -hex 32)" node --import tsx "$@"
    }
    local_node scripts/db-check.mjs
    local_node server.ts
    ;;
  validate)
    compose config -q
    node --import tsx --input-type=module -e '
      import {MYSQL_CONFIG as c} from "./server/config.ts";
      if(c.host!=="127.0.0.1" || c.port!==3307 || c.database!=="map2medic_dev" || c.user!=="map2medic_dev" || c.password!==process.env.MYSQL_PASSWORD) throw Error("Unexpected target");
      console.log(c.host,c.port,c.database)'
    ;;
  migrate) npm run db:migrate ;;
  setup)
    compose up -d --wait --wait-timeout 150
    npm run db:check
    count=$(sql 'SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE()')
    if [[ "$count" == 0 ]]; then
      npm run db:migrate -- --initialize
    elif [[ "$(sql "SHOW TABLES LIKE 'schema_migrations'")" == schema_migrations ]]; then
      npm run db:migrate
    else
      echo 'Existing tables without migration history. Stopping for review.' >&2
      exit 1
    fi
    sql 'SELECT DATABASE(), COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE(); SELECT name FROM schema_migrations ORDER BY name;'
    ;;
  check) npm run db:check ;;
  stop) compose stop ;;
  shell) compose exec mysql sh -c 'MYSQL_PWD="$MYSQL_PASSWORD" exec mysql -u"$MYSQL_USER" "$MYSQL_DATABASE"' ;;
  *) echo 'Use setup, dev, check, shell, stop or validate'; exit 1 ;;
esac

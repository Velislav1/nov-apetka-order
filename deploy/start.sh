#!/bin/sh
# Пускане в контейнер. Настройва се с променливи на средата:
#   PB_ADMIN_EMAIL / PB_ADMIN_PASSWORD – вашият администраторски вход (/_/), създава се/обновява при всяко пускане
#   APTEKA_HEALTH_TOKEN                – токенът за командния център
#   PB_TRUSTED_PROXY_HEADERS           – напр. "X-Real-IP" (истинският адрес на клиента зад прокси)
set -e
cd /pb
DATA="${PB_DATA_DIR:-/pb/pb_data}"
mkdir -p "$DATA"
if [ -n "$PB_ADMIN_EMAIL" ] && [ -n "$PB_ADMIN_PASSWORD" ]; then
  ./pocketbase superuser upsert "$PB_ADMIN_EMAIL" "$PB_ADMIN_PASSWORD" --dir="$DATA" --migrationsDir=/pb/pb_migrations
fi
exec ./pocketbase serve --http="0.0.0.0:${PORT:-8090}" --dir="$DATA" \
  --hooksDir=/pb/pb_hooks --migrationsDir=/pb/pb_migrations --publicDir=/pb/pb_public

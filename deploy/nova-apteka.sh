#!/usr/bin/env bash
# Добавя нова аптека (клиент) и показва линка и кода за настройка, които давате на собственика.
# Употреба:  ./nova-apteka.sh "Аптека Здраве" apteka-zdrave
# Иска имейла и паролата на администратора (superuser), създаден при инсталацията.
set -euo pipefail
NAME="${1:?Име на аптеката, напр. \"Аптека Здраве\"}"
SLUG="${2:?Код за линка: малки латински букви, цифри и тире, напр. apteka-zdrave}"
URL="${APTEKA_URL:-https://ZAYAVKI.EXAMPLE.BG}"
[[ "$SLUG" =~ ^[a-z0-9-]{3,40}$ ]] || { echo "Кодът може да е само от малки латински букви, цифри и тире (3–40 знака)."; exit 1; }
read -rp "Имейл на администратора: " SU_EMAIL
read -rsp "Парола на администратора: " SU_PASS; echo
CODE="$(openssl rand -base64 18 | tr -dc 'A-Za-z0-9' | head -c 14)"
json() { python3 -c 'import json,sys; print(json.dumps(dict(zip(sys.argv[1::2], sys.argv[2::2]))))' "$@"; }
TOKEN="$(curl -fsS -X POST "$URL/api/collections/_superusers/auth-with-password" -H 'content-type: application/json' \
  -d "$(json identity "$SU_EMAIL" password "$SU_PASS")" | python3 -c 'import json,sys; print(json.load(sys.stdin)["token"])')"
BODY="$(python3 -c 'import json,sys; print(json.dumps({"name":sys.argv[1],"slug":sys.argv[2],"setup_code":sys.argv[3],"active":True}))' "$NAME" "$SLUG" "$CODE")"
curl -fsS -X POST "$URL/api/collections/pharmacies/records" -H 'content-type: application/json' -H "Authorization: $TOKEN" -d "$BODY" >/dev/null \
  || { echo "Неуспешно – може би кодът „$SLUG“ вече е зает."; exit 1; }
echo
echo "✓ Аптеката „$NAME“ е добавена."
echo "  Линк:              $URL/?a=$SLUG"
echo "  Код за настройка:  $CODE"
echo "Дайте ги на собственика. При първото отваряне той създава своя акаунт (Главен) с този код."

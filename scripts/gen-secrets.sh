#!/usr/bin/env bash
# يولّد الأسرار في .env إذا كانت غير مضبوطة. لا يطبع الأسرار.
set -euo pipefail
cd "$(dirname "$0")/.."

rand() { openssl rand -base64 "${1:-32}" | tr -d '\n/+=' | cut -c1-"${2:-48}"; }

if [ ! -f .env ]; then
  cp .env.example .env
  echo "[gen-secrets] أُنشئ .env من .env.example"
fi

set_kv() {
  local key="$1" val="$2"
  if grep -qE "^${key}=" .env; then
    # استبدال القيمة فقط إذا كانت فارغة أو placeholder
    local cur
    cur="$(grep -E "^${key}=" .env | head -n1 | cut -d= -f2-)"
    if [ -z "${cur}" ] || echo "${cur}" | grep -q "CHANGE_ME"; then
      # استخدم | كفاصل لتجنّب مشاكل الرموز
      sed -i "s|^${key}=.*|${key}=${val}|" .env
    fi
  else
    echo "${key}=${val}" >> .env
  fi
}

DB_PASS="$(rand 32 40)"
SESSION="$(rand 48 64)"

# اضبط فقط إن كانت placeholder
set_kv POSTGRES_PASSWORD "${DB_PASS}"
set_kv SESSION_SECRET "${SESSION}"

# قراءة قيمة مفتاح من .env بأمان (بدون تنفيذ الملف كـ shell)
getenv() { grep -E "^$1=" .env | head -n1 | cut -d= -f2- | sed 's/^"//;s/"$//'; }

# أعِد بناء DATABASE_URL من القيم الحالية
CUR_URL="$(getenv DATABASE_URL)"
if echo "${CUR_URL}" | grep -q "CHANGE_ME" || [ -z "${CUR_URL}" ]; then
  PU="$(getenv POSTGRES_USER)"; PP="$(getenv POSTGRES_PASSWORD)"; PD="$(getenv POSTGRES_DB)"
  NEWURL="postgresql://${PU:-familytree}:${PP}@family-db:5432/${PD:-familytree}?schema=public"
  sed -i "s|^DATABASE_URL=.*|DATABASE_URL=${NEWURL}|" .env
fi

chmod 600 .env
echo "[gen-secrets] تم ضبط الأسرار في .env (بصلاحيات 600)."

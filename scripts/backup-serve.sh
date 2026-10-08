#!/usr/bin/env bash
# أمر SSH مقيَّد (forced command) لسحب النسخ الاحتياطية من الـ VPS.
# يُربط بمفتاح مخصّص في authorized_keys:
#   restrict,command="/opt/family-tree/scripts/backup-serve.sh" ssh-ed25519 AAAA... family-offsite
# لا يسمح إلا بعرض النسخ وقراءتها — لا shell، ولا كتابة، ولا حذف.
set -euo pipefail
set -f  # لا توسيع لأنماط الملفات في الأمر الوارد

DIR="$(cd "$(dirname "$0")/.." && pwd)/storage/backups"
NAME_RE='^family-tree-([a-z0-9][a-z0-9_-]*-)?[0-9]{4}-[0-9]{2}-[0-9]{2}-[0-9]{6}\.tar\.gz(\.age)?(\.sha256)?$'

# shellcheck disable=SC2086
set -- ${SSH_ORIGINAL_COMMAND:-}

case "${1:-}" in
  list)
    find "${DIR}" -maxdepth 1 -type f \( -name 'family-tree-*.tar.gz' -o -name 'family-tree-*.tar.gz.age' -o -name 'family-tree-*.tar.gz.age.sha256' \) -printf '%f\n' | { grep -E "${NAME_RE}" || true; } | sort
    ;;
  get)
    name="${2:-}"
    if [[ ! "${name}" =~ ${NAME_RE} ]] || [ ! -f "${DIR}/${name}" ]; then
      echo "invalid or missing backup name" >&2
      exit 2
    fi
    cat -- "${DIR}/${name}"
    ;;
  *)
    echo "usage: list | get <backup-name>" >&2
    exit 2
    ;;
esac

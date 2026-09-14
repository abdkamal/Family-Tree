#!/usr/bin/env bash
# يسحب النسخ الاحتياطية الجديدة من الـ VPS إلى السيرفر المحلي (نسخة خارج الـ VPS).
# لا يُنزَّل إلا ما لم يُسحب من قبل، ويُتحقَّق من سلامة كل نسخة قبل اعتمادها.
# يعمل على السيرفر المحلي عبر systemd timer (deploy/offsite/).
set -euo pipefail

VPS_HOST="${VPS_HOST:-root@85.121.125.59}"
KEY="${KEY:-/root/.ssh/family_vps_backup}"
DEST="${DEST:-/opt/family-tree-offsite/backups}"
KEEP_DAYS="${KEEP_DAYS:-90}"
KEEP_MIN="${KEEP_MIN:-20}"
NAME_RE='^family-tree-[0-9]{4}-[0-9]{2}-[0-9]{2}-[0-9]{6}\.tar\.gz$'

SSH=(ssh -i "${KEY}" -o BatchMode=yes -o IdentitiesOnly=yes -o ConnectTimeout=20 "${VPS_HOST}")

mkdir -p "${DEST}"
tmp=""; work=""
cleanup() { [ -n "${tmp}" ] && rm -f -- "${tmp}"; [ -n "${work}" ] && rm -rf -- "${work}"; return 0; }
trap cleanup EXIT

pulled=0
# نلتقط القائمة أولًا حتى يفشل السكربت (وتفشل خدمة systemd) إن تعذّر الاتصال،
# بدل أن يمرّ بصمت بعبارة "0 نسخ جديدة".
names="$("${SSH[@]}" list)"
for name in ${names}; do
  [[ "${name}" =~ ${NAME_RE} ]] || continue
  [ -f "${DEST}/${name}" ] && continue

  tmp="${DEST}/.${name}.part"
  "${SSH[@]}" get "${name}" > "${tmp}"

  work="$(mktemp -d)"
  tar xzf "${tmp}" -C "${work}"
  inner="$(find "${work}" -mindepth 1 -maxdepth 1 -type d -name 'family-tree-*' | head -n1)"
  ( cd "${inner}" && sha256sum -c --quiet checksums.sha256 )
  rm -rf -- "${work}"; work=""

  mv -- "${tmp}" "${DEST}/${name}"; tmp=""
  echo "[offsite] pulled and verified ${name}"
  pulled=$((pulled + 1))
done

# الاحتفاظ المحلي: نُبقي أحدث KEEP_MIN دائمًا، ونحذف الأقدم من KEEP_DAYS فقط.
ls -1 "${DEST}"/family-tree-*.tar.gz 2>/dev/null | sort -r | tail -n "+$((KEEP_MIN + 1))" | while read -r old; do
  if [ -n "$(find "${old}" -maxdepth 0 -mtime "+${KEEP_DAYS}" 2>/dev/null)" ]; then
    rm -f -- "${old}" && echo "[offsite] retention removed $(basename "${old}")"
  fi
done || true

echo "[offsite] done: ${pulled} new backup(s); latest local: $(ls -1 "${DEST}"/family-tree-*.tar.gz 2>/dev/null | sort | tail -n1 | xargs -r basename)"

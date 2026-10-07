#!/usr/bin/env bash
# يسحب النسخ الاحتياطية الجديدة من الـ VPS إلى السيرفر المحلي (نسخة خارج الـ VPS).
# لا يُنزَّل إلا ما لم يُسحب من قبل، ويُتحقَّق من سلامة كل نسخة قبل اعتمادها.
# يعمل على السيرفر المحلي عبر systemd timer (deploy/offsite/).
#
# الإعداد بمتغيّرات بيئة فقط (لا قيم افتراضية لعناوين الخوادم في المستودع):
#   VPS_HOST  (إلزامي) user@host — مثل backup@vps.example.com
#   KEY       مفتاح SSH (افتراضي /root/.ssh/family_vps_backup)
#   DEST      مجلد الحفظ (افتراضي /opt/family-tree-offsite/backups)
# لعدة عائلات: شغّل نسخة من الخدمة لكل عائلة بـ VPS_HOST/DEST مختلفين.
set -euo pipefail
# النسخ تحوي بيانات شخصية: قراءة المالك فقط
umask 077

: "${VPS_HOST:?اضبط VPS_HOST=user@host في بيئة الخدمة (EnvironmentFile)}"
KEY="${KEY:-/root/.ssh/family_vps_backup}"
DEST="${DEST:-/opt/family-tree-offsite/backups}"
KEEP_DAYS="${KEEP_DAYS:-90}"
KEEP_MIN="${KEEP_MIN:-20}"
# family-tree-[<instance>-]YYYY-MM-DD-HHMMSS.tar.gz
NAME_RE='^family-tree-([a-z0-9][a-z0-9_-]*-)?[0-9]{4}-[0-9]{2}-[0-9]{2}-[0-9]{6}\.tar\.gz$'

SSH=(ssh -i "${KEY}" -o BatchMode=yes -o IdentitiesOnly=yes -o ConnectTimeout=20 "${VPS_HOST}")

mkdir -p "${DEST}"
tmp=""; work=""
cleanup() { [ -n "${tmp}" ] && rm -f -- "${tmp}"; [ -n "${work}" ] && rm -rf -- "${work}"; return 0; }
trap cleanup EXIT

# يسحب نسخة واحدة ويتحقق منها؛ أي فشل يُسجَّل ولا يوقف بقية النسخ
pull_one() {
  local name="$1" inner
  tmp="${DEST}/.${name}.part"
  "${SSH[@]}" get "${name}" > "${tmp}" || return 1
  work="$(mktemp -d)"
  tar xzf "${tmp}" -C "${work}" || return 1
  inner="$(find "${work}" -mindepth 1 -maxdepth 1 -type d -name 'family-tree-*' | head -n1)"
  [ -n "${inner}" ] || return 1
  ( cd "${inner}" && sha256sum -c --quiet checksums.sha256 ) || return 1
  rm -rf -- "${work}"; work=""
  mv -- "${tmp}" "${DEST}/${name}"; tmp=""
}

pulled=0
failed=()
# نلتقط القائمة أولًا حتى يفشل السكربت (وتفشل خدمة systemd) إن تعذّر الاتصال،
# بدل أن يمرّ بصمت بعبارة "0 نسخ جديدة".
names="$("${SSH[@]}" list)"
for name in ${names}; do
  [[ "${name}" =~ ${NAME_RE} ]] || continue
  [ -f "${DEST}/${name}" ] && continue
  if pull_one "${name}"; then
    echo "[offsite] pulled and verified ${name}"
    pulled=$((pulled + 1))
  else
    echo "[offsite] FAILED ${name} (يُتابع مع بقية النسخ)" >&2
    failed+=("${name}")
    # ننظّف بقايا المحاولة الفاشلة قبل التالية
    [ -n "${tmp}" ] && rm -f -- "${tmp}"; tmp=""
    [ -n "${work}" ] && rm -rf -- "${work}"; work=""
  fi
done

# الاحتفاظ المحلي: نُبقي أحدث KEEP_MIN دائمًا، ونحذف الأقدم من KEEP_DAYS فقط.
ls -1 "${DEST}"/family-tree-*.tar.gz 2>/dev/null | sort -r | tail -n "+$((KEEP_MIN + 1))" | while read -r old; do
  if [ -n "$(find "${old}" -maxdepth 0 -mtime "+${KEEP_DAYS}" 2>/dev/null)" ]; then
    rm -f -- "${old}" && echo "[offsite] retention removed $(basename "${old}")"
  fi
done || true

echo "[offsite] done: ${pulled} new backup(s); latest local: $(ls -1 "${DEST}"/family-tree-*.tar.gz 2>/dev/null | sort | tail -n1 | xargs -r basename)"
if [ "${#failed[@]}" -gt 0 ]; then
  echo "[offsite] ${#failed[@]} backup(s) failed: ${failed[*]}" >&2
  exit 1
fi

#!/usr/bin/env bash
# Run on the existing VM. Does not check out code, migrate data, or restart services.
set -euo pipefail
revision=${1:?Usage: sudo bash install-web-only.sh FULL_COMMIT_SHA [APP_DIR]}
app_dir=${2:-/opt/smart-desk}
[[ "$revision" =~ ^[0-9a-f]{40}$ ]] || { echo 'Use a full reviewed commit SHA.' >&2; exit 1; }
[[ -d "$app_dir/web" && -d "$app_dir/.git" ]] || { echo 'Existing app directory not found.' >&2; exit 1; }
cd "$app_dir"
files=(app.js devices.js index.html style.css)
manifest="$app_dir/data/web-release.sha256"
if [[ -f "$manifest" ]]; then
  (cd web && sha256sum --check "$manifest")
else
  git diff --quiet HEAD -- web || { echo 'Website has local changes. Preserve/review teammate edits before deploying.' >&2; exit 1; }
fi
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
curl --fail --silent --show-error --location "https://github.com/SVargas42/Micro-Controller-Project/archive/$revision.tar.gz" -o "$work/release.tgz"
tar -xzf "$work/release.tgz" -C "$work" --strip-components=1
for file in "${files[@]}"; do test -s "$work/web/$file"; done
node --check "$work/web/app.js"
node --check "$work/web/devices.js"
install -d -m 700 /var/backups/smart-desk
backup="/var/backups/smart-desk/web-only-$(date +%Y%m%d-%H%M%S).tgz"
tar -czf "$backup" -C "$app_dir" web
for file in "${files[@]}"; do
  install -m 644 "$work/web/$file" "$app_dir/web/.$file.new"
  mv -f -- "$app_dir/web/.$file.new" "$app_dir/web/$file"
done
(cd web && sha256sum "${files[@]}") > "$manifest"
printf 'Website updated to %s. Backup: %s\n' "$revision" "$backup"
printf 'Server process, database, secrets, device credentials, and firmware were not modified.\n'

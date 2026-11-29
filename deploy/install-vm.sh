#!/usr/bin/env bash
# Reviewed bootstrap for a clean Debian VM. Run with sudo and a DNS hostname.
set -euo pipefail
if [ "$(id -u)" -ne 0 ]; then echo 'Run with sudo.' >&2; exit 1; fi
host=${1:-}
if [[ ! "$host" =~ ^[A-Za-z0-9][A-Za-z0-9.-]+[A-Za-z0-9]$ ]]; then echo 'Provide the DNS hostname only, without https:// or a path.' >&2; exit 1; fi
if [ -e /opt/smart-desk ]; then echo '/opt/smart-desk exists; inspect/update it instead of rerunning this clean-install script.' >&2; exit 1; fi
apt-get update
apt-get install -y git curl ca-certificates xz-utils caddy
if ! command -v node >/dev/null || ! node -e 'process.exit(Number(process.versions.node.split(".")[0])>=24?0:1)'; then
  case "$(uname -m)" in x86_64) arch=x64;; aarch64) arch=arm64;; *) echo 'Unsupported Node architecture'; exit 1;; esac
  work=$(mktemp -d /tmp/smartdesk-node.XXXXXX)
  curl --fail --silent --show-error https://nodejs.org/dist/latest-v24.x/SHASUMS256.txt -o "$work/SHASUMS256.txt"
  archive=$(awk -v arch="$arch" '$2 ~ ("^node-v24\\.[0-9]+\\.[0-9]+-linux-" arch "\\.tar\\.xz$") {print $2; exit}' "$work/SHASUMS256.txt")
  test -n "$archive"
  curl --fail --silent --show-error "https://nodejs.org/dist/latest-v24.x/$archive" -o "$work/$archive"
  (cd "$work"; grep "  $archive$" SHASUMS256.txt | sha256sum --check -)
  tar -xJf "$work/$archive" -C /usr/local --strip-components=1
fi
node_path=$(command -v node)
git clone https://github.com/SVargas42/Micro-Controller-Project.git /opt/smart-desk
cd /opt/smart-desk
npm ci --omit=dev
id smartdesk >/dev/null 2>&1 || useradd --system --home-dir /opt/smart-desk --shell /usr/sbin/nologin smartdesk
install -d -o smartdesk -g smartdesk -m 700 data
DESK_HOST="$host" node --input-type=module <<'JS'
import {randomBytes} from 'node:crypto';
import {writeFileSync} from 'node:fs';
const origin='https://'+process.env.DESK_HOST;
writeFileSync('.env',`HOST=127.0.0.1\nPORT=8080\nPUBLIC_URL=${origin}\nDATA_DIR=/opt/smart-desk/data\nAPI_KEY=${randomBytes(32).toString('hex')}\nDEVICE_KEY=${randomBytes(32).toString('hex')}\nMS_TENANT_ID=\nMS_CLIENT_ID=\nMS_CLIENT_SECRET=\nMS_REDIRECT_URI=${origin}/auth/microsoft/callback\n`,{mode:0o600});
JS
chown smartdesk:smartdesk .env
sed "s|/usr/bin/node |$node_path |" deploy/smart-desk.service > /etc/systemd/system/smart-desk.service
cp /etc/caddy/Caddyfile "/etc/caddy/Caddyfile.before-smartdesk-$(date +%s)"
printf '%s {\n  encode zstd gzip\n  reverse_proxy 127.0.0.1:8080\n}\n' "$host" > /etc/caddy/Caddyfile
caddy validate --config /etc/caddy/Caddyfile
systemctl daemon-reload
systemctl enable --now smart-desk
systemctl enable --now caddy
systemctl reload caddy
curl --fail --silent http://127.0.0.1:8080/api/health
printf '\nInstalled. HTTPS target: https://%s\n' "$host"
echo 'Control/device keys are in /opt/smart-desk/.env (not printed). Verify TCP 80/443 firewall access and certificate issuance.'

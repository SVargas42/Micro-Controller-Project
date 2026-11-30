# Deploy the shared server on the GCP VM

Known VM: `microcontrolerproject`, zone `us-central1-c`, external IP observed November 29: `136.114.219.25`. This IP may change unless reserved. No deployment is implied by these files being present.

## Before installation

In your existing SSH session run `whoami`, `node --version`, and `git --version`. The server requires Node **22.13 or newer**; Node 24 LTS is the recommended tested runtime. Install a supported Node release from https://nodejs.org/ if required. Do not use Debian's older Node package if its version is below the requirement.

Choose a DNS name, point its A record at the VM, and confirm resolution. Set the same HTTPS origin in PUBLIC_URL, the Caddyfile, Microsoft Entra, the Flutter connection screen, and the ESP32 configuration. Keep Node bound to 127.0.0.1. Open inbound TCP 80 and 443 for Caddy in the GCP firewall, preserving existing SSH access. Do not expose 8080 publicly. Check the VM network tags match the firewall rule targets. A running VM or an open SSH terminal does not establish that HTTP/HTTPS is reachable.

## Install code and service

For a clean Debian VM, `deploy/install-vm.sh` automates the steps below, installs Node 24 from nodejs.org with a SHA256 check, generates separate private keys, and sets up systemd/Caddy. Review it, clone/download the repository, then run `sudo bash deploy/install-vm.sh YOUR_DNS_HOSTNAME`. It refuses to replace an existing /opt/smart-desk directory. This script does not configure GCP firewall rules or Microsoft Entra. If you do not own a domain, an IP-encoded hostname such as `136.114.219.25.sslip.io` is an optional prototype DNS address; verify resolution and certificate issuance. Its availability and the VM IP can change. Do not use it as a permanent domain without considering those dependencies.

These commands assume a clean `/opt/smart-desk` destination and Node installed at `/usr/bin/node`. Inspect existing files/services first; do not overwrite an existing deployment without backing up its .env and data directory.

```sh
sudo apt-get update
sudo apt-get install -y git caddy
sudo useradd --system --home-dir /opt/smart-desk --shell /usr/sbin/nologin smartdesk
sudo git clone https://github.com/SVargas42/Micro-Controller-Project.git /opt/smart-desk
cd /opt/smart-desk
sudo npm ci --omit=dev
sudo install -d -o smartdesk -g smartdesk -m 700 /opt/smart-desk/data
sudo cp .env.example .env
sudo chmod 600 .env
sudo chown smartdesk:smartdesk .env
sudo nano .env
```

If the repository is private, authenticate with your normal GitHub workflow; never put a personal token in a clone URL or shell history. If the smartdesk user already exists, skip useradd.

Set .env:

```dotenv
HOST=127.0.0.1
PORT=8080
PUBLIC_URL=https://YOUR_ACTUAL_DOMAIN
DATA_DIR=/opt/smart-desk/data
API_KEY=YOUR_RANDOM_CONTROL_KEY
DEVICE_KEY=YOUR_DIFFERENT_RANDOM_DEVICE_KEY
```

Generate keys on the VM with `openssl rand -hex 32` and place them directly in .env. API_KEY is the administrator's one-time setup proof; share the chosen username/password with teammates after setup, not this key. The device key may read state/statuses and send heartbeats, but cannot mutate state or connect Teams. Do not commit keys. Leave Microsoft fields blank until Entra is configured.

```sh
command -v node
sudo cp deploy/smart-desk.service /etc/systemd/system/smart-desk.service
sudo systemctl daemon-reload
sudo systemctl enable --now smart-desk
curl http://127.0.0.1:8080/api/health
sudo cp deploy/Caddyfile /etc/caddy/Caddyfile
sudo nano /etc/caddy/Caddyfile
```

Replace `desk.example.org` with your actual domain. If `command -v node` returned a path other than `/usr/bin/node`, adjust ExecStart in the service to an executable readable by smartdesk; a private per-user nvm installation is unsuitable for this system service without adjustment.

```sh
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl reload caddy
curl https://YOUR_ACTUAL_DOMAIN/api/health
sudo systemctl status smart-desk --no-pager
```

Open the HTTPS website externally, complete first-time project login setup, and use the QR code to open it on another phone. Sign in there with the shared username/password. Never submit credentials through a plain HTTP public IP address. Test changing state from two clients and restarting the service to verify persistence. Verify a real trusted certificate without bypassing browser warnings.

## Updates, backups and diagnostics

Stop the service before copying `data/desk.sqlite` for a consistent backup. Protect database backups because they contain messages and state. Tokens are intentionally not stored in SQLite; reconnect Teams after server restarts. Never copy .env into a shared backup or commit.

For updates, pull changes into the deployment, run npm ci, and restart smart-desk. Preserve .env and data/. If root cloned the repository, run Git operations as the checkout owner. Avoid force resets that could discard teammates' changes.

Diagnostics: `sudo journalctl -u smart-desk -n 50 --no-pager`, `sudo journalctl -u caddy -n 50 --no-pager`. Do not paste logs containing keys, tokens, account data or private messages into public issues. No request body/Authorization logging is enabled by this app.

This is one shared desk, one process, one database, one shared project login and one linked Microsoft account. It is not a multi-user tenant service. Budget alerts do not cap charges; monitor your GCP usage separately.

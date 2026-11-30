# Access the deployed project

Live controller: **https://136.114.219.25.sslip.io**

Installed on November 29, 2026 on the existing GCP VM `microcontrolerproject` in `us-central1-c`. The hostname encodes the observed public IP; if the VM IP changes, update the hostname, Caddy configuration, PUBLIC_URL, Microsoft redirect URI and client configurations. Reserve the IP or use a domain you control for a stable final deployment.

## Website and browser QR access

1. Open the live HTTPS address on a laptop or phone with internet access. It does not need to join the ESP32's Wi-Fi.
2. Enter your team's shared **username and password**, then Sign in. The administrator must complete the one-time setup below before the first login.
3. Status, message, timer and custom statuses are shared across clients.
4. Scan the QR under Phone access to open the same website on another device, then sign in there. The QR does not include credentials or join Wi-Fi.

## One-time administrator setup

When no project login exists, the website shows **Set up your project login**. The VM administrator retrieves the setup code privately in SSH:

```sh
sudo sed -n 's/^API_KEY=//p' /opt/smart-desk/.env
```

Enter the printed code in **One-time administrator setup code**, choose a username (3–32 letters/numbers/dots/dashes/underscores), and choose/confirm a passphrase of 15–128 characters. Spaces are allowed. Select **Create project login**. Share only the chosen username/password privately with teammates; they do not need the setup code. Setup cannot be used again after the login is created. This is a project password, not a Microsoft password.

Normal sign-in offers **Keep me signed in on this device**, which lasts up to 30 days. Uncheck it on shared machines (12-hour maximum, browser-session cookie). The website stores its session in an HttpOnly cookie, not browser JavaScript storage. Sign out revokes that device's session. Closing SSH does not stop the service. Project state, login hash and valid sessions survive server restarts. Microsoft's separate token cache still requires reconnecting Teams after a restart.

## Native Android app

Open the repository's **Actions > Project checks** and select a successful run containing the current mobile code. Download the **smart-desk-android** artifact; extract it to get app-release.apk. Build artifacts normally require GitHub sign-in and expire according to GitHub retention. Install on your Android device using your approved installation workflow. These are development-signed classroom builds, not a Play Store release.

Install the **2.1.0 or newer** APK for username/password sign-in. The app defaults to `https://136.114.219.25.sslip.io`; enter the same username/password and Sign in. It saves the expiring session in OS-backed secure storage, not the password. Scan QR can fill another server address. No project password, device key or Microsoft secret is embedded in the APK. Older 2.0 app builds used the key-based flow and should be replaced. If Android rejects an update due to different development signing keys, uninstall the old classroom build and install the new one; saved app settings will be cleared.

If no successful APK artifact is available, the native build is not ready to install yet; use the website while the build is fixed. Compilation is not evidence of testing on the BLU G50 Plus/Pixel; verify those phones separately.

## ESP32

Use **CloudTotem.ino**, not SmartDeskDemo.ino, for this architecture. See firmware/CloudTotem/README.md. It joins a network with internet access, polls this HTTPS server, and draws state on the ST7789 LCD.

The hardware teammate needs the separate device key. The VM administrator can retrieve it privately:

```sh
sudo sed -n 's/^DEVICE_KEY=//p' /opt/smart-desk/.env
```

Put it in secrets.h along with Wi-Fi credentials, the server origin and the verified root CA. Do not upload that file. The website's device indicator becomes connected after successful ESP32 heartbeats. Without a board polling the API, it correctly reports no connected ESP32 even though the website works.

Existing device keys continue to work. API_KEY is retained as the setup proof and a legacy read-only device credential; it no longer grants controller write access. The board does not need a username/password or updated firmware for this authentication change.

## Microsoft Teams

Teams integration is implemented but **not configured with a live account**. Follow [TEAMS.md](TEAMS.md). Register the project's Web application in your school/work tenant and use this exact redirect URI:

`https://136.114.219.25.sslip.io/auth/microsoft/callback`

Set the Microsoft fields in `/opt/smart-desk/.env`, restart smart-desk, then Connect Teams in the website and grant consent through Microsoft's page. Enable Use Teams status after returning. School IT may need to approve registration/consent. Reconnect Teams after a server restart because the token cache is deliberately memory-only.

## Service administration

```sh
sudo systemctl status smart-desk caddy --no-pager
sudo systemctl restart smart-desk
curl https://136.114.219.25.sslip.io/api/health
```

The application is in `/opt/smart-desk`; state is in its private `data/desk.sqlite`; keys are in its private `.env`. Both services are enabled to start at boot. Node listens only on 127.0.0.1:8080 and Caddy terminates HTTPS. Public HTTPS, the page, authenticated state retrieval and QR address were checked after installation. Physical display/phone behavior and live Teams consent were not part of those server checks.

If the shared password is forgotten, the VM administrator can deliberately reset only the project login and sessions using `scripts/reset-login.mjs --confirm` (see the script's instructions). This preserves totem state but signs out every client and requires completing setup again. There is no email-based password recovery or public account registration.

## Calendar status without Entra
See [CALENDAR.md](CALENDAR.md) to publish and connect an Outlook ICS subscription from the website. Manual status and timers override automation. Existing Android and ESP32 clients display the resulting shared status.

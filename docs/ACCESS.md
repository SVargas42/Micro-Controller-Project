# Access the deployed project

Live controller: **https://136.114.219.25.sslip.io**

Installed on November 29, 2026 on the existing GCP VM `microcontrolerproject` in `us-central1-c`. The hostname encodes the observed public IP; if the VM IP changes, update the hostname, Caddy configuration, PUBLIC_URL, Microsoft redirect URI and client configurations. Reserve the IP or use a domain you control for a stable final deployment.

## Website and browser QR access

1. Open the live HTTPS address on a laptop or phone with internet access. It does not need to join the ESP32's Wi-Fi.
2. Enter the controller access key, then Connect.
3. Status, message, timer and custom statuses are shared across clients.
4. Scan the QR under Phone access to open the same website on another device. Enter the key there too. The QR does not include credentials or join Wi-Fi.

The server administrator can retrieve only the controller key in the VM SSH terminal:

```sh
sudo sed -n 's/^API_KEY=//p' /opt/smart-desk/.env
```

Copy the printed value into the controller and share it privately with teammates. Do not post it in GitHub, screenshots or public messages. The key is not your Microsoft password. Browser stores it in sessionStorage for the current tab; Forget key removes it. Closing the server SSH window does not stop the system service.

## Native Android app

Open the repository's **Actions > Project checks** and select a successful run containing the current mobile code. Download the **smart-desk-android** artifact; extract it to get app-release.apk. Build artifacts normally require GitHub sign-in and expire according to GitHub retention. Install on your Android device using your approved installation workflow. These are development-signed classroom builds, not a Play Store release.

In the app enter `https://136.114.219.25.sslip.io`, enter the same controller key and Connect. The app's Scan QR button can fill the address from the website QR. No API key or Microsoft secret is embedded in the APK.

If no successful APK artifact is available, the native build is not ready to install yet; use the website while the build is fixed. Compilation is not evidence of testing on the BLU G50 Plus/Pixel; verify those phones separately.

## ESP32

Use **CloudTotem.ino**, not SmartDeskDemo.ino, for this architecture. See firmware/CloudTotem/README.md. It joins a network with internet access, polls this HTTPS server, and draws state on the ST7789 LCD.

The hardware teammate needs the separate device key. The VM administrator can retrieve it privately:

```sh
sudo sed -n 's/^DEVICE_KEY=//p' /opt/smart-desk/.env
```

Put it in secrets.h along with Wi-Fi credentials, the server origin and the verified root CA. Do not upload that file. The website's device indicator becomes connected after successful ESP32 heartbeats. Without a board polling the API, it correctly reports no connected ESP32 even though the website works.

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

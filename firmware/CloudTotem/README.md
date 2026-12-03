# Desk Buddy ESP32-S3 firmware

This is the cloud-connected firmware. `SmartDeskDemo` is a separate offline fallback and does not connect to the hosted website.

## What this version implements

- Generate one public UUID and retain it in ESP32 NVS across resets and normal firmware uploads.
- Device Authorization Grant: show verification URL, one-time user code, UUID suffix and expiry; respect polling intervals, slow_down, denial, expiry, rate limits and network backoff.
- Save only the device's revocable token, UUID and server binding in NVS. No site password, browser cookie or controller/device API key is used.
- Read `GET /api/device/state` about every two seconds. Successful reads provide last-seen; the old heartbeat endpoint is not used.
- Display status, manual message, focus/Pomodoro state, calendar title/timing and calendar name on a portrait 240×320 ST7789 screen.
- Buffered drawing and a separate network task keep color animation independent of slow HTTPS requests.
- Hold BOOT (GPIO0) for two seconds during normal operation to request a fresh grant. A registered UUID requires explicit website/phone recovery authorization before it can receive a replacement credential.

Initial pairing/basic reads work with server 2.3.0. Recovery, event details and effect fields require the matching 2.3.1 server changes. Deploy those changes before testing all features.

## Wiring and power

Disconnect USB before changing wiring. Use printed GPIO labels, not physical pin numbers. Confirm the existing build with the hardware teammate before moving wires.

| Waveshare ST7789 2-inch module | ESP32-S3 |
|---|---|
| VCC | 3V3 |
| GND | GND |
| DIN | GPIO11 |
| CLK | GPIO12 |
| CS | GPIO10 |
| DC | GPIO9 |
| RST | GPIO8 |
| BL | GPIO7 |

Buzzer signal remains GPIO15. `BUZZER_ENABLED` stays false until its supply and 3.3V signal compatibility are checked. The board's existing BOOT button supplies GPIO0; no new button is needed. Do not hold BOOT while resetting/powering on unless intentionally entering the bootloader.

Use a USB data cable between the laptop and the board's underside-labeled **COM** USB-C socket. Leave its other USB socket unused for this setup. The phone uses normal internet access; it does not connect to an ESP32 access point.

## Configure, build and flash

1. Install Arduino IDE 2, the Espressif ESP32 core **3.3.13**, ArduinoJson 7, Adafruit GFX, and Adafruit ST7735 and ST7789 libraries (including dependencies).
2. Copy `secrets.example.h` to **secrets.h in this sketch folder**. If using an older secrets file, replace its structure with the new example; the old DEVICE_API_KEY is no longer needed.
3. Fill in the 2.4 GHz Wi-Fi SSID/password, `DEVICE_NAME` and `DISPLAY_TZ`. The template points to **https://deskbuddies.duckdns.org**. Keep the HTTPS origin without a trailing slash. Wi-Fi must support WPA personal or a registered IoT device network; this sketch does not implement enterprise EAP or captive-portal sign-in. HTTPS and NTP access are required.
4. Leave `DEVICE_UUID` empty for a brand-new buddy. It is generated once and printed to Serial as a public identity. To restore an erased board, set DEVICE_UUID to its previously printed UUID. A conflicting saved UUID causes an error instead of silently replacing the identity.
5. `trust_anchor.h` contains the public ISRG Root X1 certificate, verified against the deployed domain's chain. The clock synchronizes before certificate-verified HTTPS. Never use setInsecure(); re-verify the trust root if the domain's certificate issuer changes.
6. Select **ESP32S3 Dev Module**, the correct COM port and 16MB flash if N16R8 is confirmed. PSRAM is not required. Leave USB CDC disabled for the USB-to-serial COM path. Keep **Erase All Flash Before Sketch Upload disabled** to preserve NVS.
7. Open `CloudTotem.ino` from this folder and upload. If necessary, hold BOOT, tap RST, release BOOT, then retry upload. Open Serial Monitor at 115200. Never share secrets.h.
8. The device shows its URL/code. Open that URL on a phone/laptop, sign in normally, review the device, compare the code and Buddy ID, then approve. The device collects its own token. The website/phone never sends a password to the ESP32.

## Recovery and identity

Restarting or reflashing normally retains both UUID and token. The same physical buddy must keep the same UUID. After a factory erase, restore the printed UUID in DEVICE_UUID rather than creating a replacement identity.

For an expired/lost/revoked token, open the signed-in device list, select **Allow re-pairing**, and confirm. Within five minutes, hold BOOT for two seconds, review the new code on the website and approve it. The server replaces the credential on the same identity record; the prior token fails immediately afterward. Removal cancels any outstanding recovery window/grant. Normal registration still rejects duplicate UUIDs.

A printed QR may use `https://deskbuddies.duckdns.org/device?device_uuid=YOUR_UUID`. It identifies the buddy and opens the site, but the temporary code must still be supplied and approved. The UUID is public; no token/device_code belongs on a printed label. On-screen QR rendering is not included; the firmware shows a readable URL and code.

The token is stored in NVS, which is not encrypted unless the board is provisioned with ESP32 flash/NVS encryption. Treat physical access as trusted for this prototype. No token, pairing device_code or password is printed to Serial. Only the public UUID is printed for labeling.

## Physical acceptance test

1. Pair and confirm website/phone lists show the same UUID suffix and online status.
2. Change status/message from the phone; check the physical display within a few seconds.
3. Run, pause, resume and complete a short timer; test a Pomodoro break and one-shot buzzer only after electrical checks.
4. With calendar automation enabled, check the title, local start/end times, total/remaining minutes and availability time. The calendar name is abbreviated when needed. Manual/focus overrides keep their existing priority.
5. Test an RGB custom status while the network is slow; verify no flashes or visible tearing. The display uses a buffered pastel cycle, not full-screen clears over SPI.
6. Disconnect Wi-Fi and restore it; the device must show offline and reconnect with the same identity. Never present a cached state as online.
7. Restart/reflash without erasing NVS and verify the UUID/token survive.
8. Remove the buddy; its token must stop working. Use explicit recovery, approve a new code, and confirm there is still one identity record.

Compilation and tests do not prove screen orientation, wiring, power, Wi-Fi access or readability on your exact module. The default font is ASCII; non-ASCII characters display as question marks. Longer text wraps within bounded regions, with ellipses if it cannot fit. Clock timezone comes from DISPLAY_TZ. Scheduled dimming and Wi-Fi setup from a phone are not implemented.

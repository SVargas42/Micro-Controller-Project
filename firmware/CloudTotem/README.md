# Cloud-connected ESP32-S3 client

Use this sketch for the shared server architecture. The original SmartDeskDemo sketch is an independent fallback and does not talk to the cloud server.

## Wiring

Disconnect USB before changing wiring. Follow pin labels rather than physical pin positions. This pin map follows the architecture proposal; confirm it with Ellis before changing existing hardware.

| Waveshare ST7789 2-inch module | ESP32 pin |
|---|---|
| VCC | 3V3 |
| GND | GND |
| DIN | 11 |
| CLK | 12 |
| CS | 10 |
| DC | 9 |
| RST | 8 |
| BL | 7 |

Buzzer signal is **GPIO15 in the proposal**, replacing the earlier suggested GPIO6. Do not move an already wired buzzer without agreeing with the hardware teammate. BUZZER_ENABLED defaults false until module supply and 3.3V control compatibility are confirmed. The software pin selection alone does not establish electrical compatibility. No external buttons are required for this architecture.

Power/program the board using one USB data cable to its underside-labeled **COM** socket. Keep the other USB socket unused for this setup. The phone connects to the hosted server through its normal internet connection; it does not join SmartDesk-Demo in this mode.

## Arduino setup

1. Install Arduino IDE 2 and esp32 by Espressif Systems, version 3.3.13 (the CI-pinned 3.x release).
2. Install ArduinoJson 7, Adafruit GFX Library, Adafruit ST7735 and ST7789 Library; accept dependencies.
3. Copy secrets.example.h to secrets.h in this folder. Set Wi-Fi details, actual HTTPS SERVER_URL (no trailing slash), read-only device key, and verified root certificate PEM. Never commit secrets.h.
4. Select ESP32S3 Dev Module, 16MB flash if N16R8 is confirmed, PSRAM disabled (not needed), and the COM port. Serial Monitor is 115200. Leave USB CDC disabled when using the USB-to-serial COM path.
5. Compile and upload CloudTotem.ino. If needed hold BOOT, tap RST, release BOOT and retry upload.
6. Verify the screen and Serial output, server device heartbeat, cross-client status changes, timer behavior, and reconnects.

The sketch connects as a station to the configured 2.4GHz WPA personal/registered device network. This is not enterprise EAP or captive-portal login code. Use campus IT's registered IoT/device network if available. Resolve campus connectivity early; the board needs outbound HTTPS and NTP. It obtains time before certificate-verified HTTPS and never calls setInsecure(). Root CA must match the actual certificate chain of your deployed domain. Renew the firmware trust root if the issuer changes.

Timer runs locally between successful polls; the board labels itself offline when requests fail. A completion chime is attempted only once for a timer session it previously observed running; booting into an old completed timer does not chime. A missed session during an outage may not chime. Heartbeat means requests are reaching the server, not proof of correct screen wiring. Adafruit's default font renders ASCII; accented/emoji messages need a future Unicode font implementation. Test short ASCII messages on the physical screen first.

There is no scheduled dimming or enterprise Wi-Fi provisioning yet. QR generation currently lives on the website; displaying a QR on the physical LCD is not implemented. API keys and Wi-Fi details are stored in the device's flash as part of firmware, so treat physical board access as trusted for this prototype.

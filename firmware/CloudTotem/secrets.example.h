#pragma once
// Copy to secrets.h on the hardware teammate's laptop. Never commit secrets.h.
const char* WIFI_SSID = "YOUR_2_4_GHZ_DEVICE_NETWORK";
const char* WIFI_PASSWORD = "YOUR_WIFI_PASSWORD";
const char* SERVER_URL = "https://desk.example.org"; // No trailing slash
const char* DEVICE_API_KEY = "YOUR_DEVICE_KEY";
// Paste the trusted root CA PEM for your deployed HTTPS certificate chain.
// Verify the issuer/chain on your actual deployment; do not assume every host uses the same CA.
const char* ROOT_CA = R"CERT(
PASTE_YOUR_TRUSTED_ROOT_CA_PEM_HERE
)CERT";
// Keep disabled until the buzzer supply, GPIO signal compatibility and GPIO15 wiring are verified.
const bool BUZZER_ENABLED = false;

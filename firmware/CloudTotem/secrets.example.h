#pragma once
#include "trust_anchor.h"
// Copy to secrets.h locally. Never commit Wi-Fi details or tokens.
const char* WIFI_SSID = "YOUR_2_4_GHZ_DEVICE_NETWORK";
const char* WIFI_PASSWORD = "YOUR_WIFI_PASSWORD";
const char* SERVER_URL = "https://deskbuddies.duckdns.org"; // No trailing slash
const char* DEVICE_NAME = "Desk Buddy";
// Leave empty to generate once in NVS. To restore a wiped board, use its printed UUID.
// An existing UUID will never be overwritten by a different configured UUID.
const char* DEVICE_UUID = "";
// Chicago/Central. Change the POSIX timezone rule if the desk is elsewhere.
const char* DISPLAY_TZ = "CST6CDT,M3.2.0,M11.1.0";
const bool BUZZER_ENABLED = false;

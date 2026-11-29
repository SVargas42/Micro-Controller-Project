# Shared API v2

Base URL: the same origin serving the website. Use HTTPS outside local development. JSON request/response bodies. Protected endpoints require `Authorization: Bearer YOUR_KEY`. Control key may read/write; DEVICE_KEY may read state/statuses and POST heartbeat only. Health/config are public and contain no secrets. API key rotation is done in .env followed by restart.

| Method | Path | Body / result |
|---|---|---|
| GET | /api/health | Public health/version |
| GET | /api/config | Public configured origin and Teams availability |
| GET | /api/state | Shared state including status object, message, deadline, timer state, remaining seconds, revision, serverTime, Teams and device summaries |
| GET | /api/statuses | Array of statuses |
| PUT | /api/state/status | {"statusId":"busy"} |
| PUT | /api/state/message | {"message":"Back at 3"}, maximum 40 Unicode characters |
| POST | /api/statuses | {"label":"Lunch","color":"#F59E0B"}, label max 16, max 10 custom statuses |
| DELETE | /api/statuses/:id | Built-ins refused; deleting active status returns to Free |
| POST | /api/timer/start | {"seconds":1500} or {"minutes":25}; 1–7200 integral seconds |
| POST | /api/timer/pause | {} |
| POST | /api/timer/resume | {} |
| POST | /api/timer/stop | {}; reset duration and return Focus to Free |
| POST | /api/timer/reset | Alias for stop |
| POST | /api/device/heartbeat | {}; marks ESP32 seen for 10 seconds |
| GET | /api/share | URL and local-generated QR PNG data URL; no keys |
| POST | /api/teams/connect | {}; returns Microsoft sign-in URL, sets browser binding cookie |
| PUT | /api/teams/mode | {"enabled":true} |
| POST | /api/teams/disconnect | {} |

The OAuth callback is /auth/microsoft/callback, protected by expiring one-use OAuth state and a browser binding cookie rather than the controller header. Tokens are never returned to clients.

Timers persist a Unix deadline in seconds (may be fractional), not a continuously written countdown. Clients receive remaining and serverTime; phones can render countdowns between polls and ESP32 uses elapsed millis. The server settles completion on reads and on its background tick. timerSessionId identifies distinct timer starts, so the device can chime once for a session it observed running. Status source is manual or teams. Manual overrides require explicit re-enable to return to Teams automation.

Errors: JSON {"error":"..."}; 400 invalid input, 401 missing/incorrect key, 403 forbidden operation/read-only key, 404 unknown ID/route, 409 Teams not linked, 413 oversized body, 429 repeated failed auth/sign-in attempts, 503 Teams not configured. Last write wins for this single-process project.

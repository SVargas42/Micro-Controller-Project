# Shared API v2

Base URL: the same origin serving the website. Use HTTPS outside local development. JSON request/response bodies. Website uses an HttpOnly session cookie and X-CSRF-Token for protected mutations. Native Android uses `Authorization: Bearer SESSION_TOKEN`. DEVICE_KEY (and legacy API_KEY) may read state/statuses and POST heartbeat only, never control state. Health/config/auth-status are public and contain no secrets.

## Sign-in endpoints

| Method | Path | Purpose |
|---|---|---|
| GET | /api/auth/status | {setupRequired:boolean} |
| POST | /api/auth/setup | {setupKey,username,password,remember}; first setup only, requires API_KEY proof |
| POST | /api/auth/login | {username,password,remember}; creates a new revocable session |
| GET | /api/auth/session | Authenticated {username,csrf,expires} |
| POST | /api/auth/logout | Revokes this session and clears browser cookie |

Browser login/setup responses contain username, csrf and expires but no bearer token. Requests with `X-Desk-Client: mobile` receive a token instead of a cookie. Native callers keep tokens in secure storage; browsers never persist passwords or keys in JavaScript storage. Remembered sessions expire absolutely after 30 days, others after 12 hours. Sessions/password hashes persist in SQLite. Passwords use scrypt (N=32768,r=8,p=3) with random salts. Cookies are Secure on HTTPS, HttpOnly, SameSite=Lax, Path=/ and use the __Host- prefix in production. Authentication endpoints reject cross-site browser origins and throttle attempts per client IP; only loopback reverse proxies are trusted for forwarding headers.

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

Errors: JSON {"error":"..."}; 400 invalid input, 401 invalid/expired session or wrong credentials, 403 forbidden operation/read-only key/CSRF failure, 404 unknown ID/route, 409 login already configured or Teams not linked, 413 oversized body, 429 repeated failed auth/sign-in attempts, 503 Teams not configured. Last write wins for this single-process project.

Calendar configuration and status endpoints are documented in [CALENDAR.md](CALENDAR.md). Calendar settings require the shared project session; device keys remain read-only.

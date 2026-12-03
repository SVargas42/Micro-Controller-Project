# Smart Desk Totem

A shared Node.js server, website, native Flutter Android app, and ESP32-S3 display client. One server owns status, custom messages, and timer state. All clients use its authenticated JSON API. This version follows the server-centered proposal; it preserves the original standalone prototype separately.

**Deployed controller:** https://deskbuddies.duckdns.org — see [access instructions](docs/ACCESS.md) for shared username/password sign-in, Android artifact and device setup.

## Run the shared server locally

Install Node **22.13+** (tested with Node 24). In the repository folder:

```sh
npm ci
```

Copy `.env.example` to `.env` (Windows: `Copy-Item .env.example .env`; Linux/macOS: `cp .env.example .env`). Start with defaults, then:

```sh
npm start
```

Open **http://localhost:8080**. On first use, the administrator creates one shared project username/password using the one-time setup code from `data/api-key`, or API_KEY in .env. After setup, teammates simply sign in with that username/password. No public registration is available. Keep setup codes private. The Windows launcher `START-DEMO.cmd` also starts this shared server, but run npm ci first.

For a phone/laptop on your LAN, set `HOST=0.0.0.0` and `PUBLIC_URL=http://YOUR_LAPTOP_WIFI_IP:8080` in .env, restart, and use that URL. Allow Node on your private network if prompted. QR codes use PUBLIC_URL, so localhost QR codes cannot connect other devices. HTTP is for controlled local testing only; use HTTPS when hosted. Do not expose port 8080 publicly.

## What is implemented

- Persistent SQLite state in `data/desk.sqlite`; state survives server restarts.
- Website: dynamic status selection, add/delete custom statuses, messages, synchronized timer controls, device connection indicator, QR access link, Outlook calendar connection, named focus timers and Pomodoro.
- Server: authenticated API, separate optional read-only device key, validation, deadline timers, shared state, heartbeat tracking, QR generation, MSAL-based delegated Microsoft Graph integration.
- Website uses protected session cookies; Flutter securely stores an expiring session token instead of a password. Sign out revokes the current device's session. Remembered sessions last up to 30 days; without remembering, website sessions are limited to 12 hours and use a browser-session cookie.
- Flutter app source: native controls and status management, username/password sign-in, secure session storage, camera QR scanning, shared API polling, Teams sync controls after website sign-in.
- Cloud ESP32 firmware source: ST7789 graphics, two-second authenticated HTTPS polling, offline indication, local countdown, and optional one-time completion tone. No external buttons are used in the current architecture.
- Deployment templates: Caddy HTTPS reverse proxy and systemd service for the GCP VM.
- Tests: server API, persistence, timer state transitions, auth, QR, mocked Graph mapping and OAuth state/replay. GitHub Actions also builds an Android APK and compiles both Arduino sketches with example configuration.

## Setup by component

| Component | Instructions |
|---|---|
| Server and GCP hosting | [Deployment](docs/DEPLOYMENT.md) |
| API shared by all clients | [API contract](docs/API.md) |
| Teams app registration and consent | [Teams setup](docs/TEAMS.md) |
| Android Flutter app build/install | [Mobile setup](mobile/README.md) |
| Cloud-connected physical screen | [Cloud hardware setup](firmware/CloudTotem/README.md) |
| Original standalone Wi-Fi/LED demo | [Preserved original guide](legacy-web/STANDALONE-SETUP.md) |

## Microsoft Teams

Connect Teams is unavailable until an administrator configures the Entra tenant/client ID, server-side secret, and exact redirect URI. A school/work account then signs in and grants delegated Presence.Read permission. School policy may require IT approval. No Microsoft passwords or client secrets belong in the phone app or firmware. The integration reads presence; it does not write your Teams status.

Manual choices and timers take priority. Select Use Teams status to return to automation. Tokens are held only in memory, so reconnect Teams after server restart. One Microsoft account drives this one shared desk.

## Original prototype

`firmware/SmartDeskDemo/` still hosts its own SmartDesk-Demo Wi-Fi/webpage and drives the RGB LED. `node legacy-server.mjs` runs its independent browser simulator. Neither synchronizes with the new shared server. `node prepare-firmware.mjs` embeds files from `legacy-web/` into that original sketch only; it does not overwrite the cloud controller.

## Checks and current verification limits

```sh
npm test
npm audit
```

Server tests run locally; Graph calls are mocked in tests, not a claim of live Microsoft consent. Flutter and Arduino builds require their SDKs or the included GitHub Actions workflows. Physical device/BLU phone validation and actual VM deployment must be verified separately. No cloud deployment or Teams account connection is implied by running the local project.

Never commit .env, data/, secrets.h, credentials, or private account information. Keep `package-lock.json` committed so teammates and the VM install the same server dependencies.

## Calendar alternative
Published Outlook ICS feeds can drive scheduled Busy/Free status without Entra. Connect the link privately in the website; see [calendar setup and behavior](docs/CALENDAR.md). Existing Android and ESP32 clients display the shared result. This reflects scheduled availability, not live Teams presence.

## Desk Buddy pairing (local implementation; not deployed)

The site extends **Express 5 / Node.js** with the existing `server.mjs` API, `lib/auth.mjs` shared-project login (scrypt password hash, opaque cookie/native sessions, CSRF), and built-in Node **SQLite** (`data/desk.sqlite`). No replacement login, new framework, or external identity provider is used. Existing `/api/state` behavior and status/message/timer controls are preserved, including calendar event titles as the effective `message`.

### Ownership and browser flow

There is currently **one shared project login and desk workspace per installation**, not separate personal desks. All teammates using that login share its state/devices. An additive migration gives this login a stable random `workspace_id`; existing credentials, sessions and desk data remain valid. First-time replacement-login setup creates a new workspace identity. Device tokens and pending requests from the old identity are rejected. Multiple personal accounts would require a separate state/account architecture change; this feature does not pretend to add them.

1. Connect the Desk Buddy to Wi-Fi with internet access and a trusted HTTPS server origin.
2. Device starts the grant below with public client ID `desk-buddy-esp32`, scope `desk:read`, required persistent `device_uuid`, and optional human-readable `device_name`.
3. Device displays the returned **verification_uri and user_code**. It may additionally render `verification_uri_complete` as a QR; never use the secret device_code in a QR or URL.
4. Person opens `/device`, signs in through the existing website, and selects **Review device**. The complete URI prefills the code but never approves automatically. Compare the code with the device in hand; the device-provided name is unverified.
5. Review identifies the signed-in project, device name, permanent UUID suffix, exact user code, expiry and read-only data access. Choose **Approve read-only access** or **Deny**.
6. Device obtains its own credential through polling; the signed-in **Devices** section lists it once the grant is collected. It shows name, Buddy ID (last eight characters of device_uuid), online/last-seen, rename and remove. Removal revokes access and retains the permanent identity record. Online means a successful state read within 15 seconds; the list updates about every five seconds. Revoke takes effect on the next state request without waiting for token expiry.

### Exact ESP32 API contract

All paths are relative to the configured server origin. **HTTPS with certificate validation is mandatory**; the only HTTP exception is loopback (`localhost`, `127.0.0.1`, `[::1]`) for local development. Non-loopback HTTP device authorization fails closed. Do not disable TLS validation. No client secret, user password, browser cookie or controller key belongs in this flow. JSON responses and auth/device-state errors are `Cache-Control: no-store`.

**1. POST `/api/oauth/device_authorization`** — unauthenticated public client. Send `Content-Type: application/x-www-form-urlencoded` (JSON is also accepted):

```text
client_id=desk-buddy-esp32&scope=desk%3Aread&device_uuid=550e8400-e29b-41d4-a716-446655440000&device_name=Door%20Desk%20Buddy
```

`device_name` is optional (default `Desk Buddy`); names must be 1–40 characters without control characters. `client_id`, exact scope and `device_uuid` are required. UUIDs use canonical hyphenated form (RFC variant, version 1–8; random v4 recommended), are normalized to lowercase and are not secrets. Successful HTTP 200 JSON:

```json
{
  "device_code": "<opaque secret; retain temporarily on device>",
  "user_code": "ABCD-EFGH",
  "verification_uri": "https://YOUR_HOST/device",
  "verification_uri_complete": "https://YOUR_HOST/device?user_code=ABCD-EFGH",
  "expires_in": 300,
  "interval": 5
}
```

`device_code` is a random 256-bit secret. The user code is eight random characters formatted as two groups. The request expires five minutes after creation, including when approved but not collected. Wait **at least interval seconds before the first poll**. Show both the plain verification URL and code even if using QR.

**2. POST `/api/oauth/token`** — unauthenticated, same content types:

```text
client_id=desk-buddy-esp32&grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Adevice_code&device_code=<URL-ENCODED-DEVICE-CODE>
```

Success HTTP 200 (this is the approved outcome; there is no separate `approved` error):

```json
{
  "access_token": "<unique opaque device credential>",
  "token_type": "Bearer",
  "scope": "desk:read",
  "expires_in": 7776000,
  "device_id": "<server record UUID>",
  "device_uuid": "550e8400-e29b-41d4-a716-446655440000"
}
```

The credential expires after **90 days**, is returned only once and has no refresh token. Store it securely on the ESP32; erase the temporary device code after success. If the one-time response is lost, the identity has already been registered; stop and request administrator recovery. Do not mint a replacement UUID. Use the owner-authorized recovery flow below. Never print secrets to serial logs or embed them in firmware source. The server stores only SHA-256 hashes of device tokens, device codes and user codes; credentials do not inherit a browser session.

Token error JSON is `{ "error": "<code>" }` with HTTP 400 unless specified:

| error | Firmware action |
|---|---|
| `authorization_pending` | Keep displaying the code; poll after the current interval. |
| `slow_down` | Add at least **five seconds permanently** to the current interval and use the larger of that result and returned `interval` (seconds). Wait that interval before every subsequent poll. Each early poll increases the enforced interval by five seconds. |
| `access_denied` | Stop polling and show denied. Start a new request only on an intentional retry. |
| `expired_token` | Stop polling; discard codes and offer to pair again. |
| `invalid_grant` | Unknown or already-collected device code. Stop this grant; pair again. |
| `invalid_client` / `invalid_scope` / `unsupported_grant_type` / `invalid_request` | Fix firmware/request configuration; do not loop rapidly. |
| HTTP 429 `slow_down` with `interval` and `Retry-After` | Wait at least the larger instructed delay and retain normal slow-down backoff. |
| HTTP 503 `temporarily_unavailable` (or `invalid_request` for insecure origin) | Retry transient overload with backoff; verify HTTPS origin and initial site setup. |

On network timeouts, back off exponentially (at least doubling polling delay); do not exceed the grant's original expiration. Respect errors even if the user just approved. Polling limits apply before issuing any credential. A consumed grant cannot issue another token.

**3. GET `/api/device/state`** — only the paired device credential:

```http
Authorization: Bearer <access_token>
```

HTTP 200 response example:

```json
{
  "status": { "id": "focus", "label": "Focus", "color": "#8B5CF6" },
  "message": "Project meeting",
  "timerState": "running",
  "remaining": 1460,
  "timerDurationSec": 1500,
  "timerEndsAt": 1796001500,
  "updatedAt": 1796000000,
  "serverTime": 1796000040,
  "timerSessionId": 4
}
```

`status.id` may be a custom status ID. `message` is the same effective display text as website `/api/state`, including calendar title when applicable. `timerState` is `idle`, `running`, `paused` or `completed`. `remaining`/`timerDurationSec` are seconds. `timerEndsAt` is Unix seconds (0 without a running deadline); `updatedAt` is Unix seconds and `serverTime` Unix seconds with possible fraction. `timerSessionId` preserves one-tone-per-focus-session firmware behavior. The device projection excludes credentials, private calendar configuration, user information and device-management data. Display-only event timing, manual message and timer/effect metadata are added in v2.3.1 as described below.

Poll state about every **two seconds**, decrement the local countdown between successful responses only when `timerState=running`, and resynchronize on receipt. State reads are capped at 120/minute/device; a 429 includes Retry-After. Successful reads update that device's last-seen timestamp. On connection failure, show offline and retry with backoff rather than inventing new shared state. HTTP 401 `{ "error": "invalid_token" }` means invalid, expired, revoked or wrong-workspace credential: clear it and report that the registered device needs administrator recovery; do not silently generate a different UUID. It also includes `WWW-Authenticate: Bearer ...`. Other methods on this endpoint return 403 for a valid device token.

A paired token is **not** accepted by `/api/state`, heartbeat, status/message/timer writes, account endpoints, calendar configuration or device management (401). It grants only `GET /api/device/state`. Existing legacy API_KEY/DEVICE_KEY paths remain compatible with existing firmware; new firmware must use pairing rather than those shared keys. Paired-device revocation does not revoke a legacy shared key.

### Site-only API contract

These use the existing signed-in project session. Every POST/PATCH/DELETE below requires `X-CSRF-Token` from `/api/auth/session`, including when using a native bearer-backed site session. Cross-origin writes are rejected. Do not implement these requests on the ESP32.

| Method and path | Request | Response |
|---|---|---|
| `GET /api/devices` | Session required | `{devices:[{id,name,created_at,expires_at,last_seen,revoked_at,online}]}`; no token hashes/secrets |
| `POST /api/device/verification` | `{user_code:"ABCD-EFGH"}` | `{request_id,approval_token,device_name,device_uuid,device_label,scope,user_code,expires_at}`; an expiring, session-bound review proof, not an approval |
| `POST /api/device/decision` | `{request_id,approval_token,decision:"approve"}` or `"deny"` | `{ok:true,decision}`; no device credential returned to the browser |
| `PATCH /api/devices/:id` | `{name:"Door buddy"}` | `{ok:true}` |
| `DELETE /api/devices/:id` | Empty JSON | `{ok:true}`; idempotent revocation for an owned device |

Management timestamps and review `expires_at` are **Unix milliseconds**; `last_seen`/`revoked_at` can be null. Invalid/expired/wrong-project user codes return 404 `invalid_user_code`; stale/replayed/wrong-session approval proofs return 400 `invalid_request`. Another workspace's device IDs return 404. Bad names return 400 `invalid_device_name`. Auth/CSRF failures use existing 401/403 semantics. Review another code invalidates only the browser's local review; a later server review replaces the previous proof for that request.

### Storage, limits, rollout and verification

- Additive SQLite migration: `login_credentials.workspace_id`, `device_pairings`, `paired_devices`, `device_limits`. Back up the private SQLite database before eventual deployment. Workspace ownership is checked during review, approval, credential exchange, every state read and management; there is no client-supplied account/workspace selector.
- Pairing codes and session-bound review proofs are short-lived; only hashes persist. Tokens are independent random 256-bit values with exact `desk:read` scope. Do not log request bodies/Authorization headers or raw codes/tokens in app, proxy or firmware diagnostics. The shared project's trusted teammates can manage all its devices.
- Persistent limits: authorization 10/IP/5min and 200 globally/5min; token polling 300/IP/min and 3000 globally/min plus enforced per-grant interval; verification 10/IP/10min and 20/workspace/10min; decisions 30/workspace/10min; at most 500 live pending requests and 50 active credentials/workspace. Expired rate buckets and requests expired over 24h ago are cleaned during rate checks. No changes to GCP firewall, TLS, or existing login settings are required.
- The existing `scripts/reset-login.mjs` removes sessions/credentials. Replacement setup generates a new workspace ID, so former paired credentials and pending grants fail. Desk state remains as before. No personal-account registration is added.
- **Not deployed by this change.** When deployment is authorized: back up SQLite, install with `npm ci`, run `npm test`, restart the existing service so migrations execute, verify HTTPS and perform a real device pairing. Never expose the Node port publicly.
- **Firmware still requires implementation**: add the unpaired/awaiting-approval/paired state machine, display URL/code (optional QR), form-encode grant requests, implement all polling/error/backoff rules, keep the token/device ID/expiry in protected persistent storage, call `/api/device/state`, and handle revocation/expiry/offline recovery. Never store the user's site password/cookie. Preserve certificate validation and provide a deliberate local “forget/re-pair” action. Current CloudTotem firmware is unchanged and still uses its legacy key.
- Run `npm test`: regression coverage plus pairing approval/denial/expiry, slow_down/pending, single-use exchange, stored hashes, CSRF/session binding, limits across service instances, immediate revocation, read-only access, last-seen, migration and cross-workspace isolation. Isolation tests use two independent project installations and a deliberately substituted workspace ID because production currently supports a single shared account per installation.

Protocol reference: [RFC 8628](https://www.rfc-editor.org/rfc/rfc8628.html). The public client ID is an identifier, not proof of genuine hardware; the user's physical-code comparison is essential.

## Custom timers and Pomodoro

Named focus timers support 1–120 minutes. Pomodoro supports focus 1–120 minutes, break 1–60 minutes and 1–12 rounds. Each round includes a break, including the last round. Set focus, break and round values directly in the timer form. Preset controls were removed to keep this workflow simple. The active timer persists on the server and is shared across clients.

Focus uses Focus status; breaks use Free. Pause/Resume preserves the current phase. Stop/reset clears the plan and resets to its focus duration. Calendar automation stays paused until explicitly resumed. Deadlines advance even with browsers closed; phases catch up after downtime. The server checks phases every 15 seconds and on state requests. Current ESP32 firmware displays countdown/status, but not the website task label or round details.

POST /api/timer/start accepts {seconds,label}; POST /api/timer/pomodoro accepts {focusSeconds,breakSeconds,rounds,label}, protected by existing session/CSRF rules. State adds timerLabel and nullable timerPlan {focusSeconds,breakSeconds,rounds,round,phase}; phase is focus or break. Standalone requests remain compatible.

Phone access includes a larger QR and Copy link. Outlook ICS instructions appear in a collapsible panel. Panel transitions respect reduced-motion preferences.

Custom statuses support optional colorEffect: solid (default) or rainbow. Rainbow animates slowly in the website, honors reduced-motion preferences and retains a valid HEX fallback for existing hardware clients. POST /api/statuses accepts colorEffect; PATCH /api/statuses/:id updates it for custom statuses only. Built-in effects remain fixed.

Suggested colors can be customized with Edit palette and restored with Reset palette. Palette choices are saved only in the current browser. Solid and RGB swatches control custom status appearance; the Color heading does not open the native picker.

## Calendar connections and message editing

The website keeps unsent message drafts through background polling and reports saving, saved and failed states. Press Send message to publish. The preview shows the manual note alongside the separate calendar event card; the existing API message field retains its event-title behavior for older clients. Calendar timing is additive in calendar.activeEvent, so existing firmware remains compatible but needs an update to render the new event details.

Connect up to five named Outlook ICS calendars. Their timed busy events are combined; the earliest active event is shown, and overlapping or adjacent events extend the busy-until time. Event cards show the title, local start/end time, total duration, remaining minutes and calendar name. Focus/Pomodoro continues to take precedence. Published feeds are scheduled availability, not live Teams presence.

Refresh defaults to five minutes and can be set to 1, 2, 5, 10 or 15 minutes for all calendars. The server checks due refreshes every 15 seconds; Outlook's publishing delay still applies. Manual Refresh now is also available. Failed feeds show a warning and use bounded cached data; disconnected or stale feeds do not silently remain current. Existing single-calendar settings migrate automatically. Private feed URLs remain server-side and are omitted from state and management responses.

Protected controller APIs (existing session/CSRF rules):
- POST /api/calendars {name,url}: 201 with calendar summary; validates Outlook HTTPS .ics URL, unique link, name 1–40 characters, maximum five calendars.
- DELETE /api/calendars/:id: 200 summary; 404 for unknown ID.
- PUT /api/calendar/settings {refreshMinutes}: 200 summary; 400 for unsupported intervals.
- Existing PUT /api/calendar {url} replaces the collection with a single calendar for backward compatibility. DELETE /api/calendar disconnects all. Existing mode/refresh endpoints apply to the collection.
- Summary includes refreshMinutes and calendars [{id,name,lastSyncAt,error}]. Active calendar automation includes activeEvent {title,startsAt,endsAt,durationSec,remainingSec,busyUntil,calendarName,serverTime}; timestamps here are milliseconds since epoch. activeEvent is null outside a current event or during manual/focus overrides. Existing top-level timer fields and units are unchanged.

The RGB website effect shares a single continuous animation color across elements; polling updates no longer reset it to the fallback. Reduced-motion preferences use a static color. The signed-out page includes a Desk Buddy introduction without changing login requirements.


### Permanent device identity

Generate device_uuid once per physical buddy and persist it in ESP32 NVS. Preserve it across restarts and firmware updates; restore the assigned UUID after a factory reset rather than silently creating a new identity. This public UUID is separate from device_code/user_code (temporary pairing) and access_token (secret, revocable). A printed label may show the UUID and last eight characters; no secret belongs in its QR. No permanent-QR routing or firmware provisioning implementation is added by this update.

POST /api/oauth/device_authorization requires device_uuid. Missing/malformed UUID: HTTP 400 {"error":"invalid_device_uuid"}. Duplicate UUID: HTTP 409 {"error":"device_uuid_exists"}; applies to an unexpired pending/approved grant or any registered identity, including removed/expired credentials and other workspaces. Do not retry by generating a new UUID. Denied/expired unregistered grants can intentionally retry their same UUID. Normal grant expiry/slow_down behavior is unchanged.

Approval response includes device_uuid and device_label (last eight lowercase UUID characters). Token success includes device_uuid alongside device_id (the existing opaque server record ID). GET /api/devices returns device_uuid and device_label per entry. Approval and website/Android lists display Buddy ID followed by that suffix. Suffixes are visual hints only, may collide, and must not be used for authorization or uniqueness. Full UUID uniqueness is enforced in SQLite. UUID is device-supplied identification, not proof of hardware authenticity; still compare the one-time pairing code before approval.

DELETE /api/devices/:id revokes the credential immediately, marks the buddy removed, and retains its UUID/name/history record. It does not free the UUID for new registration. Credential replacement uses the explicit owner-authorized recovery flow below. Ownership transfer across workspaces is not supported. The Android app retrieves CSRF through login/session APIs before management writes.

Existing paired records without a UUID receive one stable generated UUID during migration without changing their current credential; reconcile that assigned identity with firmware/printed labels before UUID-aware provisioning. Old uncollected grants without a UUID are denied and must restart with device_uuid. Existing login/status/message/timer behavior and the read-only device state shape remain unchanged.


### Firmware integration and recovery (v2.3.1)

GET /api/device/state retains existing fields and adds status.colorEffect (solid/rainbow), manualMessage, timerLabel, nullable timerPlan, and nullable calendarEvent. calendarEvent contains {title,startsAt,endsAt,durationSec,remainingSec,busyUntil,calendarName,serverTime}. Event timestamps/serverTime inside calendarEvent use Unix milliseconds; top-level serverTime/timerEndsAt still use Unix seconds. No ICS URL is returned. Firmware displays manualMessage alongside event details, and uses event times instead of an idle focus countdown while a current event is active.

POST /api/devices/:id/recovery requires the existing owner session and CSRF, including native bearer sessions. Body {}. HTTP 200 {ok:true,recovery_expires_at:<Unix milliseconds>}; 401/403 for auth/CSRF failure, 404 for another workspace/unknown ID, 429 with Retry-After for rate limits. It arms replacement for five minutes and invalidates any older recovery grant for that identity. The current token is not changed merely by arming the window.

While that window is open, the physical device intentionally starts POST /api/oauth/device_authorization with its SAME device_uuid and recovery:true (JSON boolean; form value true is accepted), normal client_id/scope/device_name. Normal duplicate registration remains HTTP 409. The request still displays a fresh one-time user code and needs an explicit signed-in approval. Review includes recovery:true. On successful token exchange, the existing device_id, device_uuid, name and created_at are preserved; only its credential/expiry are replaced, last-seen is reset, and revocation/recovery flags are cleared. The old token fails immediately. Removing a buddy cancels outstanding recovery grants/windows, so an already-approved recovery grant cannot resurrect a subsequently removed buddy. Both grant expiry and the owner window are enforced.

The new firmware retains UUID/token/server binding in ESP32 NVS and uses certificate-verified HTTPS. It shows a URL and code, supports pending/slow_down/denied/expired outcomes and backoff, and uses successful state reads instead of legacy heartbeats. Hold BOOT for two seconds during normal operation to intentionally request a grant; for a registered identity first select Allow re-pairing in the site or Android list. A printed QR can open /device?device_uuid=<UUID>; the website rejects a reviewed code whose UUID differs from that printed label. This does not authorize a device on its own. No on-screen QR rendering is implemented.

Flash instructions, exact wiring and physical acceptance tests are in firmware/CloudTotem/README.md. Use the current secrets.example.h with Wi-Fi, DEVICE_NAME, optional restore DEVICE_UUID and DISPLAY_TZ; no user password or static API key belongs in it. The public CA is in trust_anchor.h. Normal flash uploads must preserve NVS; after a factory erase restore the printed UUID. NVS is plaintext unless hardware flash/NVS encryption is separately provisioned. Physical testing is still required.

Device management is now on /device, reached from the login screen’s Pair or manage a Desk Buddy link or the signed-in header’s Devices link. The main desk dashboard no longer shows the full device panel. Pairing, UUID details and management still require the existing login/session and CSRF checks.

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

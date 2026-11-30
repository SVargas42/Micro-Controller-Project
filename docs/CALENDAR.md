# Calendar-based desk status (no Entra registration)

This reads a published Outlook ICS subscription. It follows your schedule, not live Teams presence. The existing Android app and ESP32 display the resulting shared status without firmware or app changes. Configure the feed in the website, including from a phone browser.

## Connect your calendar

1. In Outlook on the web, open **Settings > Calendar > Shared calendars > Publish a calendar**. Your school may disable publishing; if this section is absent, ask IT whether published ICS feeds are allowed.
2. Choose the calendar and a publishing level that includes event titles (often “Can view titles and locations”). Publish it and copy the **ICS** subscription link, not the HTML link or an invitation link. This must be a live subscription, not a downloaded .ics file.
3. Open https://136.114.219.25.sslip.io and sign in with the shared project login.
4. Under **Outlook calendar / Follow your schedule**, paste the link into **Published Outlook ICS link**, then **Save calendar link**.
5. Select **Use calendar status**. Check that a successful checked time appears without a refresh error.
6. Add a short, timed event marked Busy around the current time. Wait for Outlook's published feed to update and the automatic five-minute refresh, or select **Refresh now** to request a fetch sooner. The preview, app and connected ESP32 should show Busy. Once the event ends, status returns to Free within about 15 seconds of a server check, provided the feed is fresh.

Keep the ICS link private: anyone holding it may read the published calendar. Do not put it in GitHub, screenshots, QR codes or chat. This app stores it in the VM's private SQLite database (and database backups). It never returns the URL or event descriptions. The current event title is visible in authenticated status responses and on the desk screen. All signed-in teammates share control of this desk and can replace or disconnect the feed.

## Rules and limits

- Any overlapping timed event blocks availability, unless cancelled, transparent/free, or explicitly marked FREE by Outlook. Tentative and out-of-office timed events count as Busy. Overlapping events remain Busy until all blocking events end.
- All-day events are ignored. The active event title (up to 40 characters) appears below the countdown while calendar control is active. Descriptions, attendees and locations are not displayed or persisted. Timing ranges and titles are cached only in server memory. With overlapping events, the earliest-starting active event supplies the title. Missing titles show “Scheduled event”; availability-only feeds may supply a generic “Busy” title.
- Daily/weekly/etc. recurrences, time zones, exclusion dates and changed occurrences are handled by node-ical. Timestamp values without an explicit time zone are interpreted by the parser in UTC; use ordinary Outlook-created events with proper zones.
- Server fetches the feed every five minutes, then checks cached event boundaries every 15 seconds. Outlook publishing/cache delay can be longer; **Refresh now** cannot force Microsoft to publish new data immediately.
- Manual status selection or starting a focus timer pauses calendar control. Select **Use calendar status** to resume; running or paused focus timers still take precedence. Calendar and Teams automation cannot control the desk simultaneously.
- On refresh failure, the last valid schedule can be used for up to 15 minutes. After that, automation holds the last desk status and reports unknown availability rather than declaring Free. Check the error and last checked time.
- Configuration and enabled preference survive server restarts. The server must fetch a new feed before automation resumes. Your custom message is preserved and returns outside active events or during manual/focus overrides. Calendar events do not start/reset the Pomodoro countdown: start that timer manually, after which it counts down and completes automatically.
- Only HTTPS .ics URLs on outlook.office365.com, outlook.office.com and outlook.live.com are accepted. Redirects are rejected. Downloads are capped at 2 MiB, and parsing runs in a memory/time-limited worker. Other providers need explicit implementation and verification.
- **Disconnect calendar** removes the stored link and stops calendar control; the current desk status stays until changed. To revoke the published URL itself, unpublish it in Outlook. Old VM backups may retain prior configuration.

## API (shared login required)

| Endpoint | Body / behavior |
|---|---|
| `PUT /api/calendar` | `{ "url": "https://…/calendar.ics" }` saves/replaces the link with automation paused |
| `PUT /api/calendar/mode` | `{ "enabled": true }` enables calendar control and fetches if due; false returns to manual |
| `POST /api/calendar/refresh` | Refreshes the feed now; does not re-enable manual overrides |
| `DELETE /api/calendar` | Removes the link and disables sync |

`GET /api/state` includes `calendar: {configured, enabled, lastSyncAt, error, busy, activeTitle}`. `busy` is true/false for a fresh schedule or null when unknown. `lastSyncAt` is Unix milliseconds. `source` is `calendar` while calendar control is selected, otherwise `manual` or `teams`. Device keys can read status but cannot configure calendars.

Microsoft publishing instructions: https://support.microsoft.com/en-us/outlook/share-your-calendar-in-outlook-on-the-web

`message` is the effective screen text (active calendar title or custom message); `manualMessage` retains the editable custom message. Existing app/ESP32 clients show the effective text without an update. `activeTitle` is null outside calendar-controlled events. Titles are rendered as plain text.

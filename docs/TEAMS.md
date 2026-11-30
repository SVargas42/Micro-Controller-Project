# Microsoft Teams presence setup

Teams presence is optional. The manual controls, message, timer and custom statuses work without Microsoft configuration.

## Why an app registration is necessary

Microsoft must know which application requests access before a Teams user can consent. Register this project once in Microsoft Entra. The person whose presence should drive the desk then signs in through Microsoft's own page. We never collect their Microsoft password.

This build uses one **school/work account** per shared desk and delegated **Presence.Read**, calling `GET https://graph.microsoft.com/v1.0/me/presence`. Personal Microsoft accounts are not supported by this API. Do not request Presence.Read.All or write permissions for this use case. School policies may require administrator approval even when a permission does not intrinsically require admin consent.

## Registration

1. Visit https://entra.microsoft.com/ with the school/work account. Switch to the intended school directory.
2. Open **Identity > Applications > App registrations > New registration** (portal navigation may vary).
3. Name it **Smart Desk Totem**. For this single-school project select **Accounts in this organizational directory only**.
4. Add a **Web** redirect URI: `https://YOUR_DOMAIN/auth/microsoft/callback`. For local development, separately register `http://localhost:8080/auth/microsoft/callback`.
5. Record **Application (client) ID** and **Directory (tenant) ID**.
6. In **API permissions**, add **Microsoft Graph > Delegated permissions > Presence.Read**. The sign-in also requests offline_access for refresh. Do not grant application-wide permissions.
7. Under **Certificates & secrets**, create a short-lived client secret according to school policy. Put its **value**, not secret ID, directly into the server's .env. Never put it in chat, GitHub, Flutter, QR codes or ESP32 firmware.
8. Set MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET and MS_REDIRECT_URI in .env. The redirect origin must match PUBLIC_URL. Restart the server.
9. Open the website at that exact origin, sign in with your shared project username/password, and select **Connect Teams**.
10. Microsoft presents sign-in and consent. After returning, explicitly select **Use Teams status**.

If you cannot register the application or see **Need admin approval**, ask campus IT to register/approve this limited delegated application. Do not try to bypass tenant policy. The application stays usable manually while approval is pending.

## Behavior

- Server polls Graph every 15 seconds while enabled. Device and frontend polling is separate.
- Available maps to Free; Busy/InACall/InAMeeting/Presenting map to Busy; DoNotDisturb/Focusing map to Focus.
- Away, Offline and unknown presence leave the existing status unchanged. The website shows the received presence.
- Manual status choices and timer actions set the desk to manual mode. Use Teams status to resume automatic status changes; a running or paused focus timer still takes precedence.
- The app only reads presence. Selecting Free in this project does **not** change your Teams status.
- Messages stay manually controlled; Teams status notes/calendar contents are not imported.
- Errors leave the last desk status intact and are shown in the controller. Graph 429 responses cause backoff.
- OAuth uses Microsoft MSAL, a browser-bound one-use state, PKCE, and server-side client secret. Token cache stays in server memory. After restarting the server, reconnect Microsoft and enable sync again.
- Any teammate signed into the shared project login can replace/disconnect the linked account. Individual accounts/roles are not used in this project.

Official references: https://learn.microsoft.com/en-us/graph/api/presence-get?view=graph-rest-1.0 ; https://learn.microsoft.com/en-us/entra/msal/javascript/node/acquire-token-requests .

# Deploy the browser interface without changing the display connection

Use `deploy/install-web-only.sh` on the existing VM with a reviewed full commit SHA. It refuses to overwrite locally modified web files, backs up the current website, and installs only `web/app.js`, `web/devices.js`, `web/index.html`, and `web/style.css`. It does not pull/check out the server, install packages, restart services, modify SQLite, change credentials, or flash hardware.

After the app validation passes and the release is on GitHub:

1. Download `deploy/install-web-only.sh` from that same pinned commit to `/tmp/desk-web-only.sh` and inspect it.
2. Run `sudo bash /tmp/desk-web-only.sh FULL_COMMIT_SHA /opt/smart-desk`.
3. Reload the website and check sign-in, message saving, timer controls, calendar controls, and the connected display. A browser reload retrieves the new interface; no server restart is needed.

If the script detects teammate edits, stop and reconcile them before deploying. Do not bypass that check. For a browser-only rollback, extract the reported backup's `web` directory into the app directory; preserve a separate copy of the current web directory first. Update/remove `data/web-release.sha256` as appropriate after a deliberate rollback, before the next managed web deployment.

The recent experimental ESP32 sketch/recovery/device-state additions have been reverted in source. Earlier UUID identification remains. This does not change what is already flashed on your teammate's ESP32, nor does it modify the running server. Keep the working sketch and device credentials backed up with your teammate; do not replace them with the repository sketch during this interface update.

# Solar

Production: https://maxbye.co/solar/. Static files from `maxbye3/Solar` are packaged by `maxbye3/max-game`'s Deploy game workflow.

Mobile charging log with percentage gained (0–100 per session), start and finish clock times in the device's time zone, and an optional description for placement or setup notes. The form uses the most recent occurrence of the finish time and supports sessions that span midnight. The session list opens on the most recent session date, and the date picker shows earlier sessions. Calendar stamps continue to use the finish date in America/New_York. Open-Meteo provides current weather for Cape Town, South Africa. Sessions save the current weather snapshot at the time of logging. Weather errors never prevent logging.

Uses the calendar's existing Firebase project and owner authentication. Saves a unique `solarSessions` entry, `stamps.solar.<date>`, and cumulative `dailyCounts.<date>.solarPercent`, `solarMinutes`, and `solarSessions` in one transaction on `calendar/calendar`. Transactions recompute that day's totals from saved sessions, preserve unrelated data, and deduplicate retries. Signed-in owners can edit a saved session or confirm its deletion. Moving a session recalculates both affected calendar days. Multiple sessions can exceed 100% cumulatively. Zero-gain sessions are valid.

A submitted session is retained under `solar-pending-session-v1` until the server confirms it. Offline, rejected and ambiguous saves never appear as successes; reconnecting or signing in retries the same ID. The existing calendar rules allow writes only for the verified owner. No new Firebase rules or API keys are needed. Opening the page never creates a session.

Run `npm test`. Browser checks: `PLAYWRIGHT_MODULE=/path/to/playwright TEST_URL=http://localhost:4174 node tests/browser.cjs` (serve the workspace containing `solar/` and `cal/`).

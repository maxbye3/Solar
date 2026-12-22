# Solar

Production: https://maxbye.co/solar/. Static files from `maxbye3/Solar` are packaged by `maxbye3/max-game`'s Deploy game workflow.

Mobile charging log with percentage gained (0–100 per session), start and finish clock times in Washington, DC, and automatic Washington, DC weather from Open-Meteo. The weather snapshot is the current observation when the session is logged, not an average over the exposure. Weather errors never prevent logging. DC dates use America/New_York, including daylight saving time. The form uses the most recent occurrence of the finish time and supports sessions that span midnight. The calendar uses the DC finish date.

Uses the calendar's existing Firebase project and owner authentication. Saves a unique `solarSessions` entry, `stamps.solar.<date>`, and cumulative `dailyCounts.<date>.solarPercent`, `solarMinutes`, and `solarSessions` in one transaction on `calendar/calendar`. Transactions recompute that day's totals from saved sessions, preserve unrelated data, and deduplicate retries. Multiple sessions can exceed 100% cumulatively. Zero-gain sessions are valid.

A submitted session is retained under `solar-pending-session-v1` until the server confirms it. Offline, rejected and ambiguous saves never appear as successes; reconnecting or signing in retries the same ID. The existing calendar rules allow writes only for the verified owner. No new Firebase rules or API keys are needed. Opening the page never creates a session.

Run `npm test`. Browser checks: `PLAYWRIGHT_MODULE=/path/to/playwright TEST_URL=http://localhost:4174 node tests/browser.cjs` (serve the workspace containing `solar/` and `cal/`).

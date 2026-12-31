# Promptly moderation setup

## Render environment

Set these variables on the Render web service:

- `DATABASE_URL`: Neon PostgreSQL connection string. Keep it private; never commit it or paste it into chat.
- `PROMPTLY_MODERATION_ADMIN_KEY`: a long random secret used to unlock the private moderation dashboard. Generate one locally with `openssl rand -hex 32`, then paste it directly into Render's Environment Variables.

The server creates/updates the `moderation_reports` table from `db/schema.sql` at startup. Report submission stays unavailable until that migration succeeds. If Neon is unreachable, ordinary chat remains available.

## Health check

The app exposes `GET /healthz` as a lightweight platform health endpoint. It returns `200 ok` when the web process is responding and intentionally does not fail just because optional Neon report storage is unavailable. Render can use `/healthz` as its service health-check path.

## Dashboard

Open `/moderation.html` on the deployed Promptly site and enter the moderation key. The key is held in the browser session only and sent over HTTPS as a bearer token. Do not share it or store it in a public place.

The dashboard supports pending, reviewed, dismissed, actioned, and all-report views. The API is rate-limited, and repeated failed key attempts from one client address are temporarily blocked. A report is an allegation, not proof; review the transcript before deciding what action is appropriate. Report lists contain metadata and evidence counts only; transcript text and images are fetched after a moderator expands a report. Conversation-text searches run server-side so transcripts do not need to be sent with every list refresh.

## Evidence and retention

- No unreported conversation is persisted to Neon.
- On submission, the server stores at most the latest 24 text messages, with sender labels and timestamps.
- It also stores up to the latest 3 shared images, each limited to a 1 MB data URL (roughly 750 KB of image data). Larger images are not attached to reports.
- Voice recordings are never copied into report evidence.
- Image evidence is held in server memory only during the active chat and is persisted only after the user explicitly submits a report.
- Pending reports are automatically deleted 30 days after submission.
- When a report is marked reviewed, dismissed, or actioned, the entire record is scheduled for deletion 7 days after review.
- A cleanup job runs at startup and every six hours while the Render service is running. It deletes all expired reports, including pending reports past their 30-day deadline.
- This is an application-level retention policy, not a guarantee of legal compliance or a substitute for a published privacy policy.

## Email notifications

Brevo is intentionally not wired yet. The moderation flow works without email; add notifications after the database and dashboard have been tested end-to-end. Notification emails should contain no transcript or sensitive report evidence.


Report submission attempts are throttled to one per socket every five seconds, in addition to the per-session rolling report limit and the one-report-per-chat guard.

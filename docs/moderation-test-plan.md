# Moderation feature acceptance test

Run this only on a test deployment/database until the feature has been reviewed and merged.

## Configuration
- Confirm Render has a valid `DATABASE_URL` for the Neon project.
- Generate a private `PROMPTLY_MODERATION_ADMIN_KEY` with `openssl rand -hex 32` and add it directly to Render Environment Variables.
- Wait for a successful deploy and confirm the server log says the moderation schema is ready. Never paste either secret into an issue or chat.

## Report submission
1. Open Promptly in two separate browser sessions and match them into one room.
2. Exchange text messages in both directions; include a harmless test string that can be found in the transcript.
3. Send an image and a voice note as well.
4. From one participant, open Report, choose a reason, and submit.
5. Confirm the reporter sees success and both participants leave the room.
6. Open the Safety Desk at `/moderation.html`; authenticate with the admin key.
7. Confirm the report includes the reason, names, timestamps, and recent text only. Confirm the image and voice-note contents are absent.
8. Try a second report from the same chat and confirm it cannot be submitted.

## Review and retention
1. Mark a test report reviewed, dismissed, and actioned in separate test reports.
2. Confirm each status appears in its matching filter and the review timestamp/deletion schedule is visible.
3. For a controlled retention test, set a test row's `delete_after` to a timestamp in the past, then wait for the next cleanup run or restart the service. Confirm the row is deleted.
4. Confirm pending reports do not receive a deletion timestamp.

## Failure behavior
- Temporarily test with an invalid database URL on a non-production test service: ordinary chat should still work and the report form must show a failure instead of claiming success.
- Test the dashboard with a wrong key and confirm report data is not returned.
- Restore the correct database URL immediately after the test.

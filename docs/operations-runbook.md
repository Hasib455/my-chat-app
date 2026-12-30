# Promptly operations and release checklist

## Production endpoints

- Public chat: `/`
- Moderation workspace: `/moderation.html`
- Liveness endpoint: `/healthz`

`/healthz` intentionally checks whether the Node process can answer HTTP requests. It does not depend on Neon, so an optional moderation-database outage does not make the core chat appear dead. A successful response is plain-text `200 ok`.

The Render service health-check path is configured as `/healthz`.

## Before merging a release

1. Confirm the pull request targets `main` and is based on the latest `main`.
2. Wait for the GitHub Actions validation workflow to pass.
3. Review the diff for unexpected files, environment values, or database changes.
4. Merge only when tests pass and the change is safe for the live service.
5. After merge, confirm the matching Render deployment reaches `live`.
6. Inspect Render application logs for startup errors and database initialization failures.

Render auto-deploys commits pushed to `main`; do not trigger a second manual deploy after a successful auto-deploy.

## Moderation operations

- Open `/moderation.html` and sign in with the private moderation key configured as `PROMPTLY_MODERATION_ADMIN_KEY` in Render.
- The dashboard keeps the key in the browser's session storage only. Lock the dashboard when finished, especially on a shared device.
- A report is stored only after a user explicitly submits it.
- A submitted report ends the active chat for both participants.
- The captured transcript is limited to the most recent 24 text messages. Up to three recent shared images are also attached when each fits the evidence size limit. Voice notes are excluded.
- Pending reports are scheduled for deletion 30 days after submission. When a report is marked reviewed, dismissed, or actioned, it is scheduled for deletion after seven days. The startup schema migration also assigns the 30-day deadline to older pending reports that predate this policy.
- Do not copy report transcripts into email notifications or unrelated systems.

## Realtime acceptance checks

Use two browser profiles or devices controlled by the tester. Do not submit a report in a real conversation unless both participants understand that it will end the chat.

1. Match two users with a shared interest, then match again with no shared interests to verify fallback matching.
2. Send text in both directions, including rapid consecutive messages.
3. Send an image at or below 5.5 MB; confirm a larger image is rejected before upload.
4. Record a voice note, stop it manually, and confirm the microphone indicator turns off. Confirm the automatic 25-second stop also works.
5. Start a video call, accept it on the other device, verify audio/video in both directions, then end it from each side. Confirm the button shows its calling/connected state and that the in-call status changes when media arrives.
6. Test the in-app incoming-call prompt (accept, decline, Escape/backdrop decline), microphone and camera toggles, no answer, simultaneous requests, denied permissions, a permission prompt left unanswered, and disconnect during setup. Each case should restore the Video button, reset media controls, and release acquired tracks.
7. Repeat the call test across different networks. Promptly uses public STUN servers by default and supports optional short-lived TURN REST credentials. Until a TURN relay is provisioned and configured, some restrictive NATs/firewalls may still prevent calls even when signaling is correct.
8. Test typing indicators and message reactions in both directions.
9. Open Sticker Studio, create a preview, edit the caption/style, send the sticker, and confirm the generated PNG appears for both participants. Verify that opening or previewing a sticker does not send anything until the user taps Send sticker.
10. Test the mobile chat experience: images should appear as compact previews and open full-screen when tapped; a normal message tap should not open reactions, while the smiley-plus and a long-press should.
11. Open the emoji catalogue from the attachment menu and from the reaction tray; verify search, categories, skin-tone variants, emoji insertion, and a custom emoji reaction between both participants.
12. In Appearance Studio, choose a wallpaper on desktop and iPhone Safari. Verify it appears only in the chat surface, the full image remains visible, and it survives a reload (wallpaper data is stored locally in IndexedDB). Remove it and confirm the chat surface returns to its theme background. Change the outgoing message glass colour and verify it persists after reload.
13. Send a text message from one device and confirm the sender sees `Sent`, then `Seen` after the recipient's chat is visible. Background the recipient tab, send another message, return to the tab, and confirm the pending read receipt arrives.
14. Leave a chat from one device. Confirm both devices immediately return to setup without a blocking alert.
15. Test the AI mention, room cooldown, usage cap, and private unlock.
16. In a dedicated test chat, submit a clearly labelled test report, confirm the chat ends for both users, sign in to the Safety Desk, review the report, and verify its status changes.
17. Confirm the report contains recent text plus up to three eligible images, excludes voice notes, and that dashboard counts, search, filters, and status actions work.
18. On desktop, switch between Wide view and Phone view; reload and confirm the selected layout persists. On mobile, verify the layout switch is hidden and the chat remains full-width.
19. Open a shared image and use Copy. Confirm the destination receives actual image data (not a URL or text). Verify unsupported clipboard browsers display a clear message and never copy the image URL.

## Launch-readiness items

- Promptly currently requires an adult (18+) confirmation before matchmaking. The server independently checks the confirmation flag; this is a self-attestation, not identity or age verification.
- Review `/privacy.html`, `/terms.html`, and `/safety.html` before launch. The operator contact, governing law, data-controller details, provider agreements and final legal review remain to be completed. These draft pages use `noindex` until that work is complete; switch them to indexable only after approval.
- TURN is optional. Configure `PROMPTLY_TURN_URLS` and `PROMPTLY_TURN_SHARED_SECRET` only after a TURN REST-compatible relay is provisioned. See `docs/turn-setup.md`.
- Test real devices, camera/microphone permissions, mobile data vs Wi-Fi, report submission with images, and moderator sign-in before promoting the service.

## Current operational boundaries

- Neon initialization is confirmed by the production startup log, but that does not replace a real report-submission and dashboard-authentication test.
- Email notifications are not configured. Add them only after the moderation workflow has passed its end-to-end test and a notification provider has been connected.
- Do not place API keys, database URLs, or moderation keys in source control, issue comments, screenshots, or chat messages.

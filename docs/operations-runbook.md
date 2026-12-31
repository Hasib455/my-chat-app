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

Use two browser profiles or devices controlled by the tester. Run active security probes only on the staging deployment. Do not submit a report in a real conversation unless both participants understand that it will end the chat.

1. Match two users with a shared interest, then match again with no shared interests to verify fallback matching.
2. Send text in both directions, including rapid consecutive messages. Verify reply previews, reactions, and Sent/Seen receipts.
3. Send a normal image below 5 MB, then a second image between 5 MB and 8 MB. Confirm both arrive intact for both participants. Confirm an image above 8 MB is rejected with a clear message and does not disconnect either browser. The current limit is 8 MB for the source image; the encoded data URL and Socket.IO transport limits are larger to accommodate encoding overhead. Animated GIF/WebP files are additionally limited to 120 frames and 64 million cumulative decoded canvas pixels; malformed or over-budget animations must be rejected.
4. Test image paste, supported image-URL import, full-screen viewing, download, and image copy. A stalled DNS lookup or slow image host must time out within the bounded request deadline rather than leaving the import pending. Unsupported clipboard browsers must show a clear message and must never copy the image URL as text.
5. Record a voice note, stop it manually, and confirm the microphone indicator turns off. Confirm the automatic 25-second stop also works. Test sending and playback in both directions.
6. Test GIF search, preview, sending and receiving. Confirm the app remains usable when the GIPHY key is absent or the provider is unavailable.
7. Open Sticker Studio, create a preview, edit the caption/style, send the sticker, and confirm the generated PNG appears for both participants. Verify previewing a sticker does not send anything until the user taps Send sticker.
8. Open the emoji catalogue from the attachment menu and reaction tray; verify search, categories, skin-tone variants, emoji insertion, and a custom emoji reaction between both participants.
9. Start a video call, accept it on the other device, verify audio/video in both directions, then end it from each side. Confirm the button shows its calling/connected state and that the in-call status changes when media arrives.
10. Test the in-app incoming-call prompt (accept, decline, Escape/backdrop decline), microphone and camera toggles, no answer, simultaneous requests, denied permissions, a permission prompt left unanswered, and disconnect during setup. An unanswered request must close the incoming-call prompt on both sides after 30 seconds; a late response or a new request must not revive the expired prompt. Also exercise an immediate accept as soon as the incoming prompt appears and a delayed/lost request acknowledgement; the caller must still correlate the response using its pre-generated request ID, and an unconfirmed request must clean up after the eight-second acknowledgement timeout. Each case should restore the Video button, reset media controls, and release acquired tracks.
11. Repeat video calls across different networks, ideally Wi-Fi and mobile data. Promptly uses public STUN servers by default and supports optional short-lived TURN REST credentials. Until a TURN relay is provisioned and configured, some restrictive NATs/firewalls may still prevent calls even when signaling is correct.
12. Test typing indicators and message reactions in both directions.
13. In Appearance Studio, choose a wallpaper on desktop and iPhone Safari. Verify it appears only in the chat surface, the full image remains visible, and it survives a reload (wallpaper data is stored locally in IndexedDB). Remove it and confirm the chat surface returns to its theme background. Change the outgoing message glass colour and verify it persists after reload.
14. On desktop, switch between Wide view and Phone view; reload and confirm the selected layout persists. On mobile, verify the layout switch is hidden and the chat remains full-width.
15. Send a text message from one device and confirm the sender sees `Sent`, then `Seen` after the recipient's chat is visible. Background the recipient tab, send another message, return to the tab, and confirm the pending read receipt arrives.
16. Leave a chat from one device. Confirm both devices immediately return to setup without a blocking alert, then match again successfully.
17. Test the AI mention, room cooldown, usage cap, and private unlock. Confirm ordinary chat still works if the AI provider is unavailable.
18. In a dedicated staging test chat, submit a clearly labelled test report with text and eligible images. Confirm the chat ends for both users, sign in to the Safety Desk, and verify the report's contents, image evidence, counts, search, filters, status changes, and inactivity lock.
19. Repeat the core chat, media, and call flows on desktop Chrome/Firefox and mobile Safari/Chrome where available. Check for layout overflow, inaccessible controls, stuck loading states, and console errors.

## Launch-readiness items

- Promptly currently requires an adult (18+) confirmation before matchmaking. The server independently checks the confirmation flag; this is a self-attestation, not identity or age verification.
- Review `/privacy.html`, `/terms.html`, and `/safety.html` before public launch. The operator contact, governing law, data-controller details, provider agreements and final legal review remain to be completed. These draft pages use `noindex` until that work is complete; switch them to indexable only after approval.
- TURN is optional. Configure `PROMPTLY_TURN_URLS` and `PROMPTLY_TURN_SHARED_SECRET` only after a TURN REST-compatible relay is provisioned and its pricing reviewed. See `docs/turn-setup.md`.
- Neon schema initialization is confirmed by production startup logs, but this does not replace a real report-submission and dashboard-authentication test. Staging currently has no isolated moderation database configured, so do not claim that full staging moderation E2E has passed.
- Email notifications are not configured. They are not required to validate the current manual Safety Desk workflow; consider them only after the report flow is proven and an owner notification requirement is defined.
- Do not place API keys, database URLs, or moderation keys in source control, issue comments, screenshots, or chat messages.

## Current operational boundaries

- The image transport currently sends bounded data URLs over Socket.IO. The 8 MB limit is an interim ceiling, not the scalable architecture for large media or video-file sharing.
- Video calls are live peer-to-peer calls; sending recorded video files is not implemented.
- Account-based identity, invitation-only access, and object-storage media uploads are explicitly deferred product scope, not launch blockers for the current feature-completion pass.

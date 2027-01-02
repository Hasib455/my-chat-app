# Promptly product completion roadmap

Last reviewed: 31 December 2026
Application-code baseline: production commit `a5f4eca7ca99e3b199050dc09f9d992cc208b481` and staging sync commit `29779a10cd173d845fed3f080410b6d8d446bc02` include DNS-pinned and time-bounded image imports, bounded animated-image decoding, unanswered-call expiry, and client-generated video-call request IDs; both deployments were verified live on 31 December 2026.

This roadmap defines what "finished" means for the current Promptly product pass. It separates feature verification from a later public-launch programme. A deployed feature is not considered complete until its main user flows have been exercised in real browsers and its failure states are understood.

## Current product scope

Promptly is a live one-to-one, interest-based chat app with random-match fallback. The deployed feature set includes:

- Text chat, verified reply previews, reactions, typing indicators, and Sent/Seen receipts.
- Image sharing with an 8 MB source-file ceiling, image import, paste, preview, full-screen viewing, download and copy.
- Voice notes, GIPHY search, emoji catalogue, Sticker Studio, appearance themes and local wallpapers.
- Image, GIF, voice-note, sticker and reaction sends wait for server acknowledgement and surface rejection or timeout feedback.
- Incoming video-call acceptance is single-use, has an 8-second acknowledgement timeout, and cleans up the call if confirmation is lost.
- Peer-to-peer audio/video calls with call signaling, in-call controls and optional TURN support.
- Shared Gemini assistant with room-level cooldowns, usage limits and optional private unlock.
- User-submitted safety reports and a private Safety Desk backed by PostgreSQL.
- Responsive web app/PWA installation support.

Not currently implemented: recorded video-file sharing, permanent user accounts, invite-only access, object-storage uploads, and automatic email notifications. Account/invitation work and Cloudflare R2 are deliberately deferred until the current product is otherwise complete. Video-file sharing is also outside this completion pass.

## Verified engineering baseline

- Production and staging are deployed; staging is synced with the latest production changes. The deployment SHAs are recorded at the top of this document.
- Reaction delivery acknowledgements, incoming video-call acceptance timeout/duplicate-response protection, unanswered-call expiry, client-generated call request IDs with bounded acknowledgements, retryable moderation schema initialization, AI-unconfigured quota protection, DNS-pinned/time-bounded image imports, and animated-image decode budgets are included in both production and staging.
- GitHub Actions validation passed on the current production commit (syntax checks, Node test suite against PostgreSQL, production dependency audit and whitespace validation).
- The current staging security checkpoint passed its scoped manual retests for forged reply previews, the tested `send-message` room-isolation path, oversized image rejection and Socket.IO polling Origin enforcement.
- These results apply only to the tested cases; they do not prove all browser flows or all security properties.
- A top-to-bottom source review was completed on 31 December 2026. Its scope, confirmed fixes, and remaining limitations are documented in [the source audit](source-audit-2026-12-31.md).

## Completion gates

### Gate 1 — Core chat and media acceptance (highest priority)

- [ ] Match two users by shared interest and by random fallback.
- [ ] Exchange text in both directions, including rapid messages, replies, reactions, typing indicators and read receipts.
- [ ] Verify image uploads below 5 MB and between 5 MB and 8 MB on staging; verify an image above 8 MB is rejected cleanly.
- [ ] Verify image paste, supported URL import, viewer, download and clipboard copy.
- [ ] Verify voice-note recording, manual stop, automatic 25-second stop, delivery and playback; confirm rejected/timed-out sends show feedback.
- [ ] Verify GIF search and send/receive, including missing-provider behavior; confirm the picker stays open when a send is rejected or times out.
- [ ] Verify emoji catalogue and Sticker Studio preview/edit/send flows.
- [ ] Verify leaving, partner disconnect, reconnect and matching again.

### Gate 2 — Video-call reliability

- [ ] Verify request, accept, decline, cancel, no-answer, hang-up and simultaneous-call behavior.
- [ ] Verify microphone/camera permission denied, delayed permission prompt, toggles, and track cleanup.
- [ ] Verify both directions of audio/video on two real devices.
- [ ] Verify Wi-Fi-to-mobile-data and other cross-network calls.
- [ ] If STUN-only connectivity fails on common networks, select a TURN provider only after reviewing cost; configure short-lived credentials and verify relay candidates.

### Gate 3 — Moderation and operations

- [ ] Run a complete report submission and Safety Desk review with isolated test data.
- [ ] Verify report transcript/image evidence, search, filters, status transitions, retention timestamps and 15-minute inactivity lock.
- [x] Safety Desk key rotated by owner and sign-in confirmed on 31 December 2026.
- [ ] Inspect the production database connection string in Render and resolve the documented PostgreSQL SSL-mode compatibility warning if the parameter uses an affected alias.
- [ ] Decide whether staging needs a separate temporary PostgreSQL database for moderation E2E; never point staging at production data.

### Gate 4 — Cross-browser polish and release quality

- [ ] Complete desktop Chrome and Firefox acceptance.
- [ ] Complete iPhone Safari and Android Chrome acceptance where devices are available.
- [ ] Fix reproducible layout, accessibility, console, stuck-state and loading issues.
- [ ] Confirm PWA installation and return-to-chat behavior.
- [ ] Add browser-level automated tests for the highest-risk repeatable flows where they provide meaningful coverage; retain manual testing for camera/microphone and network-dependent WebRTC behavior.

### Gate 5 — Public-launch work (separate, later)

These are intentionally not blocking the current feature-completion pass:

- [ ] Decide on a custom domain and configure HTTPS.
- [ ] Complete operator contact details, governing law, privacy requests and provider/data-processing disclosures.
- [ ] Obtain appropriate legal review and only then remove `noindex` from the trust pages.
- [ ] Revisit account identity, invite-only access, upload quotas and private object storage.
- [ ] Revisit video-file sharing and scalable media delivery.
- [ ] Decide whether email notifications are genuinely needed.

## Release rule

Keep active security testing on staging and only at a defined checkpoint. For each code change, use a focused branch and PR, run CI, inspect the diff, merge only when safe, then verify the matching Render deployment. Do not claim a feature is complete from source inspection or CI alone when it still needs real-device acceptance.

## Next work order

1. Complete manual staging acceptance for the 5–8 MB image range and acknowledged image, GIF, voice-note and sticker sends.
2. Run the core two-browser acceptance pass, recording exact pass/fail evidence.
3. Complete video-call and moderation E2E checks; staging currently has no `DATABASE_URL`, so use a separately approved isolated database before attempting live moderation E2E.
4. Resolve operational warning(s) and polish only issues reproduced during acceptance.
5. Reassess the public-launch checklist after the current product gates pass.

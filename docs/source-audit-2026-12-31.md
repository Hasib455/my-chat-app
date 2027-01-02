# Promptly source audit — 31 December 2026

## Scope and method

This was a source/configuration review of the current `main` code and deployment setup, not a claim that every possible vulnerability has been found or that the app has passed a full penetration test.

Reviewed:
- `server.js`, `public/client.js`, `public/index.html`, `public/moderation.js`, `public/moderation.html`, and the main stylesheet.
- All application modules under `lib/` involved in realtime validation, image import, rate limiting, moderation, room cleanup, reply integrity, WebRTC signaling/configuration, AI output, GIF validation, and caches.
- `db/schema.sql`, package/runtime metadata, the product roadmap, operations runbook, moderation setup, and privacy/terms/safety pages.
- Existing unit/integration test coverage, GitHub Actions validation results, Render service configuration, environment-variable names, deployment status, and recent application/build logs.

## Areas reviewed

### Application and realtime flow

- Interest matchmaking and random fallback; room membership derived from server-side socket state.
- Text, image, GIF, voice-note, reply, reaction, typing, and read-receipt handlers.
- Server-authored sender identity and verified reply previews.
- Room-scoped message metadata, owner maps, bounded histories, and cleanup on leave/disconnect/report.
- Per-event and HTTP rate limits, bounded caches, and the GIPHY rolling request budget.
- AI room cooldown, room question cap, optional provider behavior, and private unlock.
- WebRTC request/response lifecycle, accepted-call signaling gate, payload validation, ICE candidate limits, and cleanup.
- Explicit report submission, transcript/image evidence bounds, moderation API authorization, status transitions, and retention cleanup.

### Browser, media, and presentation

- Safe Markdown rendering; untrusted message text is rendered through text nodes/textContent rather than HTML parsing.
- The remaining `innerHTML` assignments in the client are fixed, application-authored SVG/label fragments; no `eval` or `document.write` use was found.
- Image type/signature/dimension checks, upload size limits, clipboard import allowlist, redirect rejection, streamed byte limits, and GIF host validation.
- Voice-note MIME/size bounds and media-preview cleanup.
- Dialog labels, button types, input accessible names, duplicate HTML IDs, and responsive/reduced-motion CSS rules.
- Safety Desk uses text rendering for report content, no-store API responses, session-scoped key storage, and a 15-minute inactivity lock.

### Infrastructure and dependencies

- Render production/staging service configuration and deployment state.
- Node runtime pin: `.node-version` specifies Node 24.14.1.
- Production dependency audit and CI test workflow.
- Production and staging environment-variable key names (values were not read or exposed).

## Confirmed findings fixed in this audit pass

1. **Moderation startup recovery — fixed in PR #96.** Previously, if PostgreSQL was unavailable during process startup, the one-shot schema initialization promise resolved false permanently. Report submission and Safety Desk APIs then remained unavailable until the next deployment even if the database recovered. The new schema gate shares concurrent attempts and retries failed initialization at a bounded 30-second interval. The initial retention cleanup runs after delayed recovery. Regression tests cover retry, concurrent requests, and missing database configuration.
2. **Report-retention documentation — corrected in PR #96.** The schema and insert path enforce a 30-day deadline for pending reports and a seven-day deadline after review/resolution. README and moderation setup wording had incorrectly said pending reports remained until reviewed. The docs now match the implemented retention policy.
3. **Image-import DNS rebinding / private-network SSRF — fixed in PR #103.** The allowlisted hostname was validated before the HTTP client performed a separate DNS lookup, leaving a rebinding window. Image imports now resolve DNS, reject private/reserved IPv4 and IPv6 answers (including mixed public/private answers), and pin the HTTPS connection to a validated address while retaining hostname-based TLS verification. Redirects remain disabled and streamed bytes stay bounded. Regression tests cover DNS failures, private ranges, pinned lookups and redirects.
4. **Animated image decode budget — fixed in PR #105.** GIF and animated WebP parsing now bounds animations to 120 frames and 64 million cumulative decoded canvas pixels, rejecting malformed/truncated frame structures and frames outside the canvas. Static image canvas limits remain 32 megapixels.
5. **Unanswered video-call invitations — fixed in PR #112.** The server expired ringing calls only when another registry operation accessed them, without notifying the recipient when the 30-second deadline elapsed. A room-scoped expiry manager now notifies both peers, clears timers on accept/decline/cancel/end/room teardown, and guards stale timers against newer requests. Explicit due-call handling also prevents a new request or late response from silently consuming an expired invitation. Regression tests cover expiry, cancellation races, and stale timers.
6. **Video-call response ordering and lost acknowledgements — hardened in PR #121 (superseding the interim PR #116 response buffer).** The browser now creates a 128-bit cryptographically random request ID before sending the call request, and the server validates and uses that ID. A fast acceptance can therefore be matched even if it arrives before the acknowledgement or the acknowledgement is lost. The request acknowledgement has an eight-second timeout and safely cancels an unconfirmed request. Regression tests cover ID generation/validation and early-response ordering.
7. **Image-import request duration — fixed in PR #119.** The DNS lookup and HTTPS download now share one absolute eight-second deadline; a slow trickle response cannot extend the operation indefinitely. Interrupted responses fail cleanly, and timeout resources are cleared on success and failure. Tests cover stalled DNS and HTTP requests.
8. **AI quota when provider is disabled — fixed in PR #98.** A chat mention previously incremented the room's question count and cooldown before discovering that Gemini was not configured. Private unlock could also report success without an AI provider. The server now reports unavailability before consuming quota and refuses unlock while the provider is disabled. Regression coverage was added.

## Existing protections observed

- Socket.IO browser Origin checks, HTTP security headers/CSP, and same-origin API behavior.
- Server-side room binding rather than trusting client-supplied room IDs or sender names.
- Bounded image/audio/RTC payload validation and server-side decoded image dimension checks.
- Parameterized SQL queries and UUID validation for report status/evidence endpoints.
- Timing-safe comparison for the Safety Desk bearer key and rate limiting for failed sign-in attempts.
- Bounded in-memory state for room histories, message metadata, caches, and request budgets.
- Graceful shutdown closes Socket.IO and the PostgreSQL pool.
- CI passed syntax checks, the Node test suite against PostgreSQL, dependency audit, and whitespace validation for the audited fixes. The production dependency audit reported zero vulnerabilities.

## Remaining risks and limitations

These are not all confirmed exploitable vulnerabilities; they are known product/operational limits or areas that need a separate test.

- **No account identity:** the 18+ check is a self-attestation, not age verification. Names are user-chosen and cannot support reliable account-level enforcement or bans.
- **Per-socket abuse controls:** many event limits are per socket. An abusive client can multiply its allowance by opening multiple connections. The waiting queue and total active connection count are not globally capped. This is a resource-abuse/scaling risk, not a demonstrated exploit.
- **Single-instance in-memory architecture:** matchmaking, room state, and several rate/cache budgets live in process memory. The current Render service is one instance; restarts end active chats and horizontal scaling would require shared state/adapters and distributed limits.
- **Media transport:** images and voice notes still travel as Base64 Socket.IO payloads. The current image source limit is 8 MB, with a 32-megapixel ceiling. Object storage/direct uploads and recorded video-file sharing remain deferred.
- **Media decoding:** GIF and animated WebP now have bounded frame-count and cumulative canvas-pixel budgets, but the app still relies on header/container parsing rather than a full sandboxed image decoder. Malformed-file handling should continue to be monitored; do not increase media limits without dedicated decoder testing.
- **WebRTC connectivity:** no direct TURN environment-variable keys were listed on the production service. Whether an environment group supplies them was not established; restrictive NATs/firewalls may prevent calls. Two-device and cross-network acceptance remains outstanding.
- **Moderation staging:** staging has no `DATABASE_URL`; report submission/Safety Desk E2E has not been run there. Do not connect staging to production data. An isolated test database requires a separate cost/owner decision.
- **Optional staging integrations:** no direct service-level environment-variable keys were listed for staging, and startup logs confirm that `DATABASE_URL` is absent. Gemini, GIPHY, and TURN provider-success paths were not verified; confirm any environment-group configuration before treating them as available. Moderation storage is definitely unavailable on staging until an isolated database is configured.
- **Production PostgreSQL warning:** recent production logs still show the `pg-connection-string` warning for `sslmode=require`, `prefer`, or `verify-ca`. The current driver treats these as `verify-full`; inspect the existing Render `DATABASE_URL` privately and change only the warned parameter if needed. No production secret was read or changed during this audit.
- **Real browser acceptance:** source/CI review cannot establish actual iPhone Safari/Android Chrome rendering, camera/microphone permissions, media playback, upload behavior for the owner's 7 MB image, or ICE connectivity across networks. Those checks remain manual.

## Security checkpoint boundary

The previously completed staging retests cover only their stated cases: forged reply-preview rejection, the tested `send-message` room-isolation path, oversized-image rejection, legitimate reply rendering, and polling Origin enforcement. They do not prove every Socket.IO event or every browser transport is secure. Continue active probes only on staging, one scoped objective at a time; leave production untouched.

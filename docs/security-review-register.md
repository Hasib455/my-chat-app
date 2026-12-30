# Promptly security review register

Last source review: 2026-12-30

This register separates confirmed findings from hardening work and items that still require runtime verification. A passing CI run is not proof that the application is vulnerability-free.

## Confirmed findings and remediation

| Finding | Impact | Status |
| --- | --- | --- |
| Forged reply preview metadata | A client could display a fabricated quoted sender and statement by supplying a nonexistent message ID. This was confirmed on isolated staging. It did not grant account impersonation or room access. | Fix in PR #75; staging retest required. |
| Unbounded image pixel dimensions | A small compressed image could declare extreme dimensions and cause high memory use during browser decoding. | Header-based dimension caps added in PR #75; automated tests and staging retest required. |
| Reactions accepted arbitrary message IDs | A participant could make the server forward a reaction event for an ID not belonging to the active room. | Room message membership validation added in PR #75; automated tests and staging retest required. |

## Staging observations

- Two independent browser pairs were matched into separate rooms.
- Cross-room message probes using forged `roomId` values reached only the sender's actual room in the tested cases.
- These probes are evidence for the tested `send-message` path, not proof that every event or every room lifecycle path is secure.
- No active testing has been performed against production.

## Open risks and follow-up work

| Area | Current assessment | Next action |
| --- | --- | --- |
| Age assurance | The 18+ gate is a server-checked self-attestation flag, not verified age or identity. A modified client can submit the flag. | Decide whether self-attestation is acceptable for the service or whether a compliant age-assurance provider/process is required. |
| Socket resource abuse and AI cost | Event throttles and AI usage caps are primarily per socket or room. A client opening many sockets/rooms may multiply the per-room AI allowance and consume matchmaking/memory resources or Gemini quota. | Review platform/edge protections, connection/IP admission limits using verified Render proxy headers, and a service-wide AI spend budget. |
| Moderator credentials | The shared moderation key is held in browser sessionStorage. This is short-lived compared with localStorage, but JavaScript running on the origin can still read it. | Consider short-lived server-issued HttpOnly, Secure, SameSite cookies and key rotation/revocation. |
| Socket Origin enforcement | Same-origin validation is added for requests that supply an Origin header; clients omitting Origin are still permitted. | Verify browser polling, WebSocket upgrade, Safari and installed-PWA compatibility in staging. |
| Image validation | Header dimensions are checked, but files are not fully decoded/re-encoded server-side. | Runtime-test malformed/truncated files and consider a vetted decoder/re-encoder if media abuse remains a concern. |
| WebRTC | Source-level signaling validation exists, but video-call behavior has not yet been comprehensively tested across browsers and networks. | Run the documented staging call acceptance matrix. |
| Moderation database | Staging intentionally has no production database and moderation storage is disabled there. | Provision isolated test database credentials only if moderation workflow testing is included. |

## Review coverage

- HTTP routes: health, RTC configuration, image import, GIF proxy, session close, moderation listing/evidence/status.
- Realtime events: matchmaking, AI unlock, messages, AI responses, reports, read receipts, reactions, typing, call request/response/cancel/signal/end, voice notes, leave and disconnect cleanup.
- Client rendering: text-first Markdown rendering, safe external links, media URL validation, DOM textContent for untrusted quoted text and report evidence.
- Resource controls: HTTP rate limits, per-socket event limits, image/audio payload bounds, bounded caches and room metadata, AI usage limits and timeouts.
- Data handling: room-local ephemeral chat state; explicit report persistence; report retention rules; local-only profile/theme/wallpaper storage.

## Rules for closure

A finding is closed only after the code change is reviewed, automated regression tests pass, the fix is deployed to staging, and the relevant runtime test passes. Deferred risks remain listed until an explicit product decision or mitigation is recorded.

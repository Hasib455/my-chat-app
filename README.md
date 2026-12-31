# Promptly

Promptly is a lightweight, real-time chat experience that matches people for one-to-one conversations based on shared interests, with fallback random matching.

## Features

- Interest-based matchmaking with random fallback
- Real-time text chat, image sharing, voice notes, and peer-to-peer video calls
- Adult-only access confirmation, community safety rules, privacy notice and terms of use
- Message reactions and a shared AI assistant using Gemini
- Optional private AI unlock and per-room usage guardrails
- User-submitted moderation reports with bounded recent text and image evidence
- Private Safety Desk for report review and retention management
- Responsive interface with five curated colour palettes and private custom backdrops
- Searchable GIPHY GIF picker with server-side API key protection

## Install Promptly on your phone

Promptly includes a web app manifest and can be added to your device's home screen. Open the live site in your browser, then use **Add to Home Screen** (Safari on iPhone/iPad: Share → Add to Home Screen; Chrome on Android: browser menu → Install app or Add to Home screen). The installed shortcut opens Promptly in a standalone app-style window. An internet connection is still required for live chat and calls.

## Runtime

- Node.js 24 (same major as the Render runtime)
- Express 5 and Socket.IO 4
- PostgreSQL (Neon is supported) for moderation reports
- Render web service deployment

## Environment variables

Configure these in the hosting provider, not in source control:

| Variable | Required | Purpose |
| --- | --- | --- |
| `PORT` | Platform-provided | HTTP listener port |
| `DATABASE_URL` | Recommended | PostgreSQL connection for report storage |
| `GOOGLE_API_KEY` | Optional | Gemini-powered shared assistant |
| `PROMPTLY_AI_UNLOCK_CODE` | Optional | Private room AI usage unlock |
| `PROMPTLY_MODERATION_ADMIN_KEY` | Recommended with database | Private Safety Desk access |
| `PROMPTLY_TURN_URLS` | Optional | Comma-separated TURN/TURNS relay URLs |
| `PROMPTLY_TURN_SHARED_SECRET` | Optional | Coturn TURN REST shared secret; never exposed to browsers |
| `GIPHY_API_KEY` | Optional | GIPHY API key for searchable GIFs; stored server-side only (beta keys have a limited request quota) |

Generate a moderation key locally with `openssl rand -hex 32`. Never paste secrets into issues, commits, screenshots, or chat messages.

## Local development

```bash
npm install
npm test
npm start
```

The app listens on `PORT` when provided, otherwise port 3000. Open `http://localhost:3000`. Add a GIPHY API key as `GIPHY_API_KEY` to enable GIF search; without it, the rest of the app works normally.

## Moderation and privacy boundaries

- Unreported conversations are not written to the moderation database.
- A submitted report stores up to the latest 24 text messages and up to 3 recent eligible images (each bounded to roughly 750 KB).
- Voice notes and GIF messages are not copied into report evidence. GIF searches send the search phrase to GIPHY; selected GIF media is served by GIPHY.
- Theme palettes and custom backdrops are stored in the user's browser only; custom backdrops are not uploaded.
- Pending reports are automatically deleted 30 days after submission. Reports marked reviewed, dismissed, or actioned are deleted 7 days after review.
- Report submission ends the active chat for both participants.
- The Safety Desk is served at `/moderation.html`; keep its access key private.
- The `/healthz` endpoint checks process liveness, not PostgreSQL availability.

See the [GIF setup guide](docs/gif-setup.md), [owner launch checklist](docs/owner-launch-checklist.md), [product completion roadmap](docs/product-completion-roadmap.md), [operations runbook](docs/operations-runbook.md), [moderation setup](docs/moderation-setup.md), and [TURN setup](docs/turn-setup.md) for deployment and operational details.

Public trust pages are available at `/privacy.html`, `/terms.html`, and `/safety.html`. The current legal pages explicitly identify the operator-contact and legal-review items that must be completed before public launch. Promptly is currently configured as an 18+ service; the age confirmation is checked by both the browser and server.

## Validation

GitHub Actions runs syntax checks, the Node test suite against PostgreSQL, a production dependency audit, and whitespace validation on pushes and pull requests.

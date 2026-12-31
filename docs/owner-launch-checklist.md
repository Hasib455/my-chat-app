# Owner launch checklist

This checklist separates product acceptance from owner-only launch tasks. The core application is deployed; the remaining work is verification, a few operational decisions, and real-device acceptance.

## 1. Safety Desk access

- [x] Rotate the Safety Desk key and verify that sign-in works (completed by the owner on 31 December 2026).
- Keep the key only in Render Environment and the private browser session. Never paste it into chat, GitHub, screenshots, or source files.
- Rotate it again if it is suspected to have been exposed.

## 2. Make the PostgreSQL SSL mode explicit

The production logs previously showed a `pg-connection-string` compatibility warning for `sslmode=require`, `prefer`, or `verify-ca`. The current driver treats these as `verify-full`; the warning says a future major version will change their meaning.

- [ ] In Render Environment, inspect the existing `DATABASE_URL` without copying it into chat.
- [ ] If its query string contains `sslmode=require` (or another warned alias), change only that parameter to `sslmode=verify-full`.
- [ ] Preserve the hostname, database, username, password, and all other query parameters.
- [ ] Save and wait for **Live**. Check logs for `Moderation database schema is ready.` and confirm the warning is gone.

Do not replace the entire connection string with a guessed value.

## 3. Verify reliable video calls

Promptly uses public STUN servers by default. Some mobile networks, corporate firewalls, and restrictive NATs require a TURN relay.

- [ ] First complete the two-device call acceptance checks in the staging runbook.
- [ ] Test at least one call with both devices on different networks (for example, Wi-Fi and mobile data).
- [ ] If direct connectivity fails, choose a TURN provider or server that supports coturn REST credentials using `use-auth-secret`.
- [ ] Review provider pricing before provisioning anything.
- [ ] If a relay is selected, configure `PROMPTLY_TURN_URLS` and `PROMPTLY_TURN_SHARED_SECRET` in Render; never put the shared secret in browser code or chat.
- [ ] Verify a successful ICE relay candidate and repeat the cross-network call test.

See [TURN setup](turn-setup.md). TURN is an external service and may incur charges; do not provision one without checking cost.

## 4. Set up a proper public domain (public-launch task)

The current Render URL is `https://my-chat-app-p3p3.onrender.com`.

- [ ] Decide on a domain name you control.
- [ ] Add it to the Render service's Custom Domains settings and complete the DNS records Render provides.
- [ ] Keep HTTPS enabled and verify the root domain and any chosen `www` host.
- [ ] Update public links only after the new address works.

The npm package and in-app branding already say Promptly; that does not rename the generated Render URL.

## 5. Complete legal and privacy launch details (public-launch task)

Before publicly promoting Promptly:

- [ ] Add the operator's legal name and a monitored contact address to the privacy notice and terms.
- [ ] Decide and document the governing law and dispute/contact process.
- [ ] Confirm data-controller responsibilities and provider data-processing terms for Render, Neon, Google Gemini, fonts, and any TURN relay.
- [ ] Review report retention, backup retention, and the process for privacy requests.
- [ ] Obtain appropriate legal review for the jurisdictions where the service will be offered.

The trust pages currently remain publicly accessible but use `noindex` until these drafts are complete. Do not remove `noindex` until they have been reviewed and approved.

## 6. Real-device product acceptance

Run the checklist in [the operations runbook](operations-runbook.md) using two controlled browser profiles or devices. The highest-priority unverified flows are:

- [ ] Send an image between 5 MB and 8 MB on staging and confirm it arrives intact for both participants.
- [ ] Complete the full voice-note and GIF flows.
- [ ] Complete video-call request/accept/decline/cancel/hang-up and permission-failure cases.
- [ ] Repeat video calling across Wi-Fi and mobile data.
- [ ] Submit a clearly labelled test report and verify it in the Safety Desk, including search, filters, evidence and status changes.
- [ ] Verify the Safety Desk locks after 15 minutes without activity.
- [ ] Complete the mobile browser pass, especially iPhone Safari and Android Chrome.

Do not submit a report in a real conversation unless both participants understand that it ends the chat. Use staging and isolated test data wherever possible.

## Production boundaries

- Do not share production secrets in chat or commit them to GitHub.
- Do not add paid infrastructure without checking the cost first.
- Merging to `main` automatically deploys to Render; wait for and verify the deployment before treating a change as live.

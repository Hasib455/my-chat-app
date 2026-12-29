# Owner launch checklist

This checklist collects the remaining owner-only setup and real-device checks. The application code is deployed, but these items need your accounts, legal decisions, or physical devices.

## 1. Rotate the Safety Desk key

1. On your own computer, generate a fresh key:
   ```bash
   openssl rand -hex 32
   ```
2. Open the [Promptly Render service](https://dashboard.render.com/web/srv-d7rlilmgvqtc73bjf080).
3. Open Environment and edit only `PROMPTLY_MODERATION_ADMIN_KEY`.
4. Paste the new value into Render, save, and wait for the deployment to become **Live**.
5. Open `/moderation.html` in a private browser window and verify sign-in.
6. Do not paste the key into chat, GitHub, screenshots, or source files.

If sign-in still fails, verify that the latest deployment is live and that the value was saved without quotation marks or extra spaces.

## 2. Make the PostgreSQL SSL mode explicit

The production logs currently show a `pg-connection-string` compatibility warning for `sslmode=require`, `prefer`, or `verify-ca`. The current driver treats these as `verify-full`; the warning says a future major version will change their meaning.

- In Render Environment, inspect the existing `DATABASE_URL` without copying it into chat.
- If its query string contains `sslmode=require` (or another warned alias), change only that parameter to `sslmode=verify-full`.
- Preserve the hostname, database, username, password, and all other query parameters.
- Save and wait for **Live**. Check logs for `Moderation database schema is ready.`

Do not replace the entire connection string with a guessed value.

## 3. Enable reliable video calls with TURN

Promptly currently uses public STUN servers. Some mobile networks, corporate firewalls, and restrictive NATs require a TURN relay.

1. Choose a TURN provider or server that supports coturn REST credentials using `use-auth-secret`.
2. Follow [TURN setup](turn-setup.md) to configure the provider.
3. Add these two environment variables in Render:
   - `PROMPTLY_TURN_URLS`: comma-separated `turn:` or `turns:` relay URLs.
   - `PROMPTLY_TURN_SHARED_SECRET`: the provider's TURN REST shared secret.
4. Save and wait for **Live**.
5. Test a call between two devices on different networks, ideally Wi-Fi and mobile data.

Never put the shared secret in browser code or send it in chat. Do not add a TURN service until you have selected a provider and understand its pricing; a relay may incur usage charges.

## 4. Set up a proper public domain

The current Render URL is `https://my-chat-app-p3p3.onrender.com`.

- Decide on a domain name you control.
- Add it to the Render service's Custom Domains settings and complete the DNS records Render provides.
- Keep HTTPS enabled and verify both the root domain and any chosen `www` host.
- Update any public links or social profiles only after the new address works.

The npm package and in-app branding already say Promptly; that does not rename the generated Render URL.

## 5. Complete legal and privacy launch details

Before publicly promoting Promptly:

- Add the operator's legal name and a monitored contact address to the privacy notice and terms.
- Decide and document the governing law and dispute/contact process.
- Confirm data-controller responsibilities and provider data-processing terms for Render, Neon, Google Gemini, fonts, and any TURN relay.
- Review report retention, backup retention, and the process for privacy requests.
- Obtain appropriate legal review for the jurisdictions where you intend to offer the service.

The trust pages currently remain publicly accessible but use `noindex` until these drafts are complete. Do not remove `noindex` until they have been reviewed and approved.

## 6. Run the real-device acceptance checks

Use two devices or browser profiles controlled by the testers:

- [ ] Match, exchange text in both directions, leave, and match again.
- [ ] Send a normal image and verify the image appears for both participants.
- [ ] Record and send a voice note; confirm the microphone stops after recording.
- [ ] Test video call request, accept, decline, cancel, hang up, denied permissions, and reconnect.
- [ ] Repeat video calling across Wi-Fi and mobile data after TURN is configured.
- [ ] Submit a clearly identified test report with text and images.
- [ ] Sign in to Safety Desk, view the report and its image evidence, search, filter, and change its status.
- [ ] Confirm the Safety Desk locks after 15 minutes without activity.

Do not submit a report in a real conversation unless both participants understand that it ends the chat.

## Production boundaries

- Do not share production secrets in chat or commit them to GitHub.
- Do not add paid infrastructure without checking the cost first.
- Merging to `main` automatically deploys to Render; wait for and verify the deployment before treating a change as live.

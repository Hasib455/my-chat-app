# GIF search setup

Promptly's optional GIF picker uses the GIPHY Search API. The browser never receives the API key; requests are made by the Promptly server.

## Enable it

1. Create a GIPHY developer account and create an API key in the [GIPHY Developer Dashboard](https://developers.giphy.com/dashboard/).
2. In Render, open the Promptly service and add the environment variable `GIPHY_API_KEY` with that key.
3. Save the change and wait for the deployment to become **Live**.
4. Open a chat, choose **GIF**, search for a reaction and send one.

Do not put the key in frontend code, a public repository, screenshots or chat messages.

## Quotas and availability

GIPHY beta keys have a limited request quota (currently documented as 100 API calls per hour). Promptly adds a bounded five-minute cache (up to 100 search terms) and a shared per-process budget of 70 upstream searches per hour, leaving headroom below the beta quota. When the budget is exhausted, the API responds with HTTP 429 and a `Retry-After` header; cached searches continue to work. The picker also has a per-IP server-side rate limit. The budget is held in memory and resets when the service restarts; it is intended for the current single-instance deployment, not as a distributed quota manager. Public-scale use may require GIPHY to approve production access; check the current [GIPHY API terms and dashboard](https://developers.giphy.com/docs/api/) before launch. The GIF feature is optional: if no key is configured or the provider is unavailable, normal chat continues to work.

## Privacy and safety

- Search phrases are sent to GIPHY to retrieve results.
- Selected GIF media is loaded directly from GIPHY's media CDN by both chat participants.
- Search requests use the `pg-13` rating filter.
- GIF messages are not copied into moderation report evidence.
- Promptly only accepts HTTPS GIF media URLs from GIPHY's media subdomains.

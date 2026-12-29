# TURN relay setup for Promptly

Promptly works with public STUN servers by default. STUN is not enough on every network: restrictive NATs, carrier networks and firewalls may require a TURN relay.

## Supported configuration

The server supports the TURN REST API credential format used by coturn's `use-auth-secret` mode. The shared secret stays on the server. Promptly creates a random, short-lived username and HMAC-SHA1 credential for each browser configuration request; credentials expire after 10 minutes.

Configure these environment variables on the Render web service:

- `PROMPTLY_TURN_URLS` — comma-separated `turn:` or `turns:` URLs, for example `turn:turn.example.com:3478?transport=udp,turns:turn.example.com:5349?transport=tcp`.
- `PROMPTLY_TURN_SHARED_SECRET` — the same long random secret configured as coturn's `static-auth-secret`.

The TURN server must be configured for long-term credential authentication with the REST shared-secret mechanism (`lt-cred-mech` and `use-auth-secret`), have a matching realm, and expose its advertised listener and relay port range. Keep its system clock synchronized. Configure TLS certificates for `turns:` endpoints.

Example coturn settings (adapt addresses, realm, certificates and relay port range to the host):

```ini
lt-cred-mech
use-auth-secret
static-auth-secret=REPLACE_WITH_A_LONG_RANDOM_SECRET
realm=turn.example.com
fingerprint
no-cli
no-multicast-peers
no-loopback-peers
```

Do not paste the shared secret into source control, this repository, screenshots or chat. Do not use permanent TURN usernames/passwords in a public browser app. Use a provider that supports time-limited TURN REST credentials or this coturn shared-secret format.

## Verification

1. Set both variables in Render and save them.
2. Wait for the Render deployment to become Live.
3. Open browser developer tools on two devices and start a call.
4. In each browser, inspect the peer connection's ICE candidate pair. A successful relay candidate should have candidate type `relay`.
5. Test across mobile data and Wi-Fi, then test ending and restarting calls.

If the variables are absent, Promptly continues to use STUN only and some networks may still fail to connect. A TURN service is an external dependency; hosting and bandwidth charges depend on the provider and usage.

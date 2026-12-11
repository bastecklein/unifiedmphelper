# unifiedmphelper

Library for facilitating cross platform p2p multiplayer gaming.

**Usage**

```javascript
    import UMP from "unifiedmphelper";
```

**Live on:** none known
**Ape Market ID:** none

## TURN relay (optional, recommended)

WebRTC connects peers directly when it can (host and STUN-derived candidates).
When it cannot — symmetric NAT, a blocked multicast-DNS host candidate,
restrictive firewall, some OS/network combinations — the only thing that works
is a relay. That is TURN.

Point the library at a credential endpoint once, at startup:

```javascript
    import UMP from "unifiedmphelper";

    UMP.setTurnCredentialUrl("https://turn.apewebapps.com/turn-creds.php?id=" + username);
```

That endpoint returns short-lived credentials for the coturn server (REST-API
mode: `username = "<expiry>:<id>"`, `credential = base64(HMAC-SHA1(secret,
username))`). Nothing is baked into the client bundle, so the relay cannot be
stolen and abused.

Behaviour:

- **No URL set (default):** the static STUN list in `config.js` is used and
  nothing else changes. This is what every existing caller gets.
- **URL set:** credentials are fetched before a peer connection is built,
  cached for the lifetime the endpoint declares (`ttl`) and refreshed early so a
  running session never crosses expiry.
- **Endpoint down / slow / returning junk:** logs a warning, falls back to the
  static STUN list and retries within a minute. A broken credential service
  costs the relay fallback, never multiplayer itself.

ICE prefers host, then STUN, then relay, so connections that already work
directly do not start routing through TURN once this is enabled.

## Related

`AGENTS.md` · `TODO.md` · `documentation/decisions.md`

Team playbooks, if the parent folder is present: `../_utility/playbooks/` — `release.md`, `migrate-legacy-app.md`.

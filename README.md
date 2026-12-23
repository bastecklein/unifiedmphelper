# unifiedmphelper

Library for facilitating cross platform p2p multiplayer gaming and Socket.IO/WebSocket game servers.

**Usage**

```javascript
    import UMP from "unifiedmphelper";
```

**Live on:** none known
**Ape Market ID:** none

## Socket.IO/WebSocket game servers

Browser, packaged and Node clients can connect to a Socket.IO server instead of relying on WebRTC. The server-side implementation lives in the `unifiedmphelper/server` entry (Node.js only) and uses the same UMP message framing, chunking and control protocol as WebRTC.

```javascript
    import { SocketIOServer } from "unifiedmphelper/server";

    const server = new SocketIOServer({
        id: "my-stable-server-id",
        port: 3000,
        host: "0.0.0.0",
        publicEndpoint: "wss://game.example.com",
        autoApprove: true,
        listener: function(evt, data) {
            // joinRequest, message, clientPingUpdate, clientPingTimeout,
            // clientDisconnected, pingGameInfo, lobbyConnected, lobbyDisconnected
        }
    });

    await server.start();

    server.sendMessage({ m: "hello" }, clientId);
    server.updateExtras({ n: "My Server", p: 1, m: 20 });
```

`SocketIOServer` options:

- `id` — stable server identity used in lobby listings and message metadata.
- `port` / `host` / `httpServer` / `tls` — listen directly on a port, attach to an existing HTTP(S) server, or pass `{ key, cert }` for direct TLS. Public web clients on HTTPS need `wss://` behind a TLS reverse proxy or direct TLS.
- `publicEndpoint` (or `endpoint`) — endpoint advertised to lobby clients. Defaults to `ws://127.0.0.1:<port>` for local use. Lobby `gameInfo` carries it in the `sio` array.
- `autoApprove` — accept client join requests automatically. When false, the host receives `joinRequest` and must call `server.approveJoin(clientId)`.
- `listener` — same event-style callback used by `LocalServer`: `message` (`{ gameId, remoteId, message }`), `joinRequest`, `clientPingUpdate`, `clientPingTimeout`, `clientDisconnected`, plus `pingGameInfo`, `lobbyConnected`, `lobbyDisconnected`.
- `extras` / `updateExtras(extras)` — server browser extras for lobby `gameInfo`.
- `lobby` — optional `{ name, signalingServer, auth, secure }` to register in the existing signaling room, respond to pings and advertise `cap.sio` with `sio` endpoint metadata. Omit for LAN/offline servers.
- `pingInterval` / `pingTimeoutCount` — UMP ping cadence and missed-ping threshold.

Clients connect by lobby discovery (`GameLobby.joinServer`, which uses Socket.IO when `cap.sio` and `sio` are present) or directly:

```javascript
    import { connectToServerAddress } from "unifiedmphelper";

    const connection = connectToServerAddress("ws://127.0.0.1:3000", listener, {
        clientId: "stable-client-session-id"
    });
```

The `clientId` identifies the connection to the game host (it should match the game's session/user id for message targeting). Clients receive the same listener events as WebRTC: `joinApproved`, `serverDisconnected`, `connectionError` (optional), and `message`. Automatic reconnection is off by default; pass `reconnection: true` in options if desired. Socket.IO servers default to `ws://` for LAN/packaged use; public web play requires `wss://` with a trusted certificate.

UMP stays transport/session infrastructure: game protocol, login, saves and admin rules stay in each game's host.

## TCP/IP LAN transport

TCP/IP LAN support remains limited to the packaged `wacUtils` path from 1.1.0. Socket.IO/WebSocket already covers LAN and offline play across browser, packaged and Node clients without requiring internet signaling.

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

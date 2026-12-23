# UnifiedMPHelper decisions

## 2026-12-23 — Socket.IO/WebSocket server transport and Node server module

**Decided:** `unifiedmphelper` supports Socket.IO/WebSocket game servers through a Node-only `SocketIOServer` class exported from `unifiedmphelper/server`. It reuses UMP framing/chunking/control messages so game listeners see the same interface and events as WebRTC hosts. Clients discover the transport through lobby `gameInfo` (`cap.sio: true` plus a `sio` endpoint array) or connect directly with `connectToServerAddress` / `GameLobby.joinServerAddress`. The handshake carries a `clientId` in Socket.IO auth so host-side targeting matches the game's session id. Lobby registration is optional; the server can run fully offline/LAN. `SocketIOServer` supports `autoApprove` for dedicated hosts and otherwise preserves the existing `joinRequest` / `approveJoin` flow. Plain `ws://` covers LAN/packaged/local use; public web clients on HTTPS require `wss://` terminated by an operator reverse proxy or direct TLS options.

Shared chunk reassembly and control-message handling moved into `protocol.js` so WebRTC and Socket.IO cannot drift. Messaging queueing supports both data channels and Socket.IO sockets. Automatic Socket.IO reconnection is off by default and does not automatically re-join a game session; `serverDisconnected` remains the terminal event for game clients. This keeps the transport change small and leaves reconnect/rejoin policy to a later game-integrated change.

**Why:** Headless Node servers cannot use browser WebRTC and browsers cannot listen on raw TCP. WebSocket/Socket.IO works from web, packaged and Node clients, gives the same experience to players and lays a shared transport foundation for future Ape Apps servers without pulling game-specific logic into UMP.

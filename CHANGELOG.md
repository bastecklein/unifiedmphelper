# unifiedmphelper changelog

## 1.3.1 - 2026-12-22

### Changed

- Attach the active Ape Apps Library session credentials to signaling Socket.IO handshakes (via `GameLobby` options or the global active AAL instance).


## 1.3.0 - 2026-12-10

### Added

- Optional TURN relay support. `setTurnCredentialUrl(url)` points the library at
  a credential endpoint (coturn REST-API mode); `getIceServers()` resolves the
  ICE list asynchronously, caches it for the declared TTL and refreshes before
  expiry. Any failure falls back to the static STUN list in `config.js`, so
  enabling TURN cannot break direct connections or multiplayer itself.

### Why

Same-LAN peers can fail to connect when only mDNS-masked host candidates and
same-NAT `srflx` candidates are available (no multicast DNS resolution, no NAT
hairpin). TURN is the only universal fallback; without it those players cannot
join at all. Credentials are short-lived and served over HTTPS so the relay is
not an open proxy.

## 1.2.1 - 2026-05-25

### Changed

- Fixed recurring lobby reping refresh callback binding
- Removed insecure signaling option that disabled TLS certificate validation
- Improved RTC datachannel binary handling for ArrayBuffer, Blob, and typed array payloads
- Fixed LAN/TCP experimental callback payload variable shadowing issue
- Added listener guards to prevent callback-related runtime errors in disconnect/join/ping paths
- Updated lint dependency setup and eslint config for a clean project lint pass
- Hardened reconnect lifecycle by cleaning stale socket listeners and resetting interval timers before reconnect
- Added signal message shape guard and LAN callback cleanup to reduce edge-case runtime leaks
- Added minimal node test scaffold covering packet framing, wrap validation, chunking, and ArrayBuffer encode/decode paths
- Added npm scripts for lint and test

## 1.2.0 - 2025-11-01

## Changed

- Big refactoring into a more modular design

## 1.1.0 - 2025-04-05

### Changed

- All messages are converted to arraybuffer
- Started roughing in support for TCP/IP when using a wacutils host

## 1.0.0 - 2025-01-21

### Changed

- First release, converted from Managed Script to it's own repo
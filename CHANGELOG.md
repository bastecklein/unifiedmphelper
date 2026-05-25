# unifiedmphelper changelog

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
# unifiedmphelper

## Todo

- [ ] Decide and implement transport-level reconnect/rejoin behavior for Socket.IO clients (currently `serverDisconnected` is final; `reconnection: true` is available as an opt-in but does not re-join the game session automatically).
- [ ] Add direct-address/permalink resolution helpers when game clients need stable server-id lookup on top of UMP.
- [ ] Port/standardize the packaged wacUtils TCP/IP LAN path if native LAN TCP becomes a required transport; WebSocket already covers LAN play.
- [ ] Add optional stats/usage hooks or document how game hosts report host/server usage outside UMP.

## In Progress

## Done

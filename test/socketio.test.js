import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { Server as SocketIOServerIO } from "socket.io";
import { io as socketClientIO } from "socket.io-client";
import { SocketIOServer } from "../server.js";
import { GameLobby, connectToServerAddress } from "../unifiedmphelper.js";

function createEventCollector() {
    const events = [];
    const waiters = [];

    const listener = function(evt, data) {
        for(let i = 0; i < waiters.length; i++) {
            const waiter = waiters[i];

            if(waiter.evt === evt) {
                waiters.splice(i, 1);
                clearTimeout(waiter.timer);
                waiter.resolve(data);
                return;
            }
        }

        events.push({ evt, data });
    };

    listener.events = events;

    listener.hasEvent = function(evt) {
        for(let i = 0; i < events.length; i++) {
            if(events[i].evt === evt) {
                return true;
            }
        }

        return false;
    };

    listener.waitFor = function(evt, timeout = 3000) {
        for(let i = 0; i < events.length; i++) {
            if(events[i].evt === evt) {
                const item = events.splice(i, 1)[0];
                return Promise.resolve(item.data);
            }
        }

        return new Promise((resolve, reject) => {
            const waiter = {
                evt,
                resolve,
                timer: null
            };

            waiter.timer = setTimeout(function() {
                const idx = waiters.indexOf(waiter);

                if(idx > -1) {
                    waiters.splice(idx, 1);
                }

                reject(new Error("Timed out waiting for event: " + evt));
            }, timeout);

            waiters.push(waiter);
        });
    };

    return listener;
}

function delay(ms) {
    return new Promise(function(resolve) {
        setTimeout(resolve, ms);
    });
}

async function startSignalingRelay() {
    const httpServer = createServer();
    const ioServer = new SocketIOServerIO(httpServer, { serveClient: false });

    ioServer.on("connection", function(socket) {
        socket.on("joinroom", function(room) {
            if(room) {
                socket.join(room);
            }
        });

        socket.on("gamemessage", function(data) {
            if(data && data.destination && data.msg) {
                ioServer.to(data.destination).emit("message", data.msg);
            }
        });
    });

    await new Promise(function(resolve) {
        httpServer.listen(0, "127.0.0.1", resolve);
    });

    const address = httpServer.address();

    return {
        url: "http://127.0.0.1:" + address.port,
        close: function() {
            return new Promise(function(resolve) {
                ioServer.close(function() {
                    if(httpServer.listening) {
                        httpServer.close(function() {
                            resolve();
                        });
                    } else {
                        resolve();
                    }
                });
            });
        }
    };
}

test("SocketIOServer supports direct connection, approval and bidirectional messages", async function() {
    const serverEvents = createEventCollector();
    const ioServer = new SocketIOServer({
        id: "direct-server",
        host: "127.0.0.1",
        port: 0,
        listener: serverEvents,
        pingInterval: 0
    });

    await ioServer.start();

    const clientEvents = createEventCollector();
    const client = connectToServerAddress(ioServer.endpoint, clientEvents, {
        id: "direct-server",
        clientId: "client-1"
    });

    try {
        const joinRequest = await serverEvents.waitFor("joinRequest");
        assert.equal(joinRequest, "client-1");

        ioServer.approveJoin("client-1");

        const approved = await clientEvents.waitFor("joinApproved");
        assert.equal(approved, "direct-server");

        client.sendMessage({ type: "hello", count: 42 });

        const serverMessage = await serverEvents.waitFor("message");
        assert.equal(serverMessage.remoteId, "client-1");
        assert.equal(serverMessage.gameId, "direct-server");
        assert.deepEqual(serverMessage.message, { type: "hello", count: 42 });

        const large = "x".repeat(40000);
        ioServer.sendMessage({ type: "large", value: large }, "client-1");

        const clientMessage = await clientEvents.waitFor("message");
        assert.equal(clientMessage.remoteId, "direct-server");
        assert.deepEqual(clientMessage.message, { type: "large", value: large });

        const bytes = new Uint8Array([1, 2, 3, 4, 5]);
        client.sendMessage(bytes.buffer);

        const binaryMessage = await serverEvents.waitFor("message");
        assert.ok(binaryMessage.message instanceof ArrayBuffer);
        assert.deepEqual(Array.from(new Uint8Array(binaryMessage.message)), [1, 2, 3, 4, 5]);
    } finally {
        client.close();
        await ioServer.close();
    }
});

test("SocketIOServer autoApprove accepts clients without a joinRequest", async function() {
    const serverEvents = createEventCollector();
    const ioServer = new SocketIOServer({
        id: "auto-server",
        host: "127.0.0.1",
        port: 0,
        listener: serverEvents,
        pingInterval: 0,
        autoApprove: true
    });

    await ioServer.start();

    const clientEvents = createEventCollector();
    const client = connectToServerAddress(ioServer.endpoint, clientEvents, {
        id: "auto-server",
        clientId: "auto-client"
    });

    try {
        const approved = await clientEvents.waitFor("joinApproved");
        assert.equal(approved, "auto-server");
        assert.equal(serverEvents.hasEvent("joinRequest"), false);
    } finally {
        client.close();
        await ioServer.close();
    }
});

test("SocketIOServer allows cross-origin browser polling requests by default", async function() {
    const ioServer = new SocketIOServer({
        id: "cors-server",
        host: "127.0.0.1",
        port: 0,
        autoApprove: true,
        pingInterval: 0
    });

    await ioServer.start();

    try {
        const origin = "https://example.test";
        const url = ioServer.endpoint.replace(/^ws/, "http") + "/socket.io/?EIO=4&transport=polling";
        const response = await fetch(url, {
            headers: {
                Origin: origin
            }
        });
        const body = await response.text();

        assert.equal(response.status, 200);
        assert.equal(response.headers.get("access-control-allow-origin"), origin);
        assert.ok(body.startsWith("0{"));
    } finally {
        await ioServer.close();
    }
});

test("SocketIOServer pings clients and times out silent ones", async function() {
    const serverEvents = createEventCollector();
    const ioServer = new SocketIOServer({
        id: "ping-server",
        host: "127.0.0.1",
        port: 0,
        listener: serverEvents,
        autoApprove: true,
        pingInterval: 25,
        pingTimeoutCount: 2
    });

    await ioServer.start();

    const clientEvents = createEventCollector();
    const client = connectToServerAddress(ioServer.endpoint, clientEvents, {
        id: "ping-server",
        clientId: "ping-client"
    });

    const silentSocket = socketClientIO(ioServer.endpoint, {
        auth: { clientId: "silent-client" },
        forceNew: true,
        reconnection: false
    });

    try {
        await clientEvents.waitFor("joinApproved");

        const pingUpdate = await serverEvents.waitFor("clientPingUpdate", 1500);
        assert.equal(pingUpdate.c, "ping-client");
        assert.equal(typeof pingUpdate.p, "number");

        const pingTimeout = await serverEvents.waitFor("clientPingTimeout", 1500);
        assert.equal(pingTimeout.c, "silent-client");
    } finally {
        silentSocket.disconnect();
        client.close();
        await ioServer.close();
    }
});

test("SocketIOServer reports disconnects to the host and clients", async function() {
    const serverEvents = createEventCollector();
    const ioServer = new SocketIOServer({
        id: "disconnect-server",
        host: "127.0.0.1",
        port: 0,
        listener: serverEvents,
        pingInterval: 0,
        autoApprove: true
    });

    await ioServer.start();

    const clientEvents = createEventCollector();
    const client = connectToServerAddress(ioServer.endpoint, clientEvents, {
        id: "disconnect-server",
        clientId: "disconnect-client"
    });

    try {
        await clientEvents.waitFor("joinApproved");

        client.close();

        const disconnected = await serverEvents.waitFor("clientDisconnected");
        assert.equal(disconnected, "disconnect-client");
    } finally {
        await ioServer.close();
    }
});

test("GameLobby discovers a Socket.IO server and joins it over capability sio", async function() {
    const relay = await startSignalingRelay();
    const serverEvents = createEventCollector();
    const lobbyName = "ump-sio-test-lobby";
    const ioServer = new SocketIOServer({
        id: "lobby-server",
        host: "127.0.0.1",
        port: 0,
        listener: serverEvents,
        pingInterval: 0,
        extras: {
            n: "Test Server",
            i: "test-world"
        },
        lobby: {
            name: lobbyName,
            signalingServer: relay.url
        }
    });

    let lobby = null;
    let joined = null;

    try {
        await ioServer.start();

        await Promise.race([
            ioServer.lobbyReady,
            delay(2000).then(function() {
                throw new Error("Timed out waiting for SocketIOServer lobby registration");
            })
        ]);

        const lobbyEvents = createEventCollector();

        lobby = new GameLobby({
            name: lobbyName,
            signalingServer: relay.url,
            listener: lobbyEvents
        });

        const updated = await lobbyEvents.waitFor("gameUpdated", 3000);
        assert.equal(updated.server.id, "lobby-server");
        assert.equal(updated.server.cap.sio, true);
        assert.deepEqual(updated.server.sio, [ioServer.endpoint]);
        assert.equal(updated.server.ex.n, "Test Server");

        const clientEvents = createEventCollector();
        joined = lobby.joinServer("lobby-server", clientEvents);

        assert.ok(joined);
        assert.equal(joined.type, "sio");
        assert.equal(joined.reportedData.cap.sio, true);

        const joinRequest = await serverEvents.waitFor("joinRequest");
        assert.equal(joinRequest, lobby.id);

        ioServer.approveJoin(joinRequest);

        const approved = await clientEvents.waitFor("joinApproved");
        assert.equal(approved, "lobby-server");

        joined.sendMessage({ from: "lobby-client" });

        const delivered = await serverEvents.waitFor("message");
        assert.equal(delivered.remoteId, lobby.id);
        assert.deepEqual(delivered.message, { from: "lobby-client" });

        ioServer.sendMessage({ to: "lobby-client" }, lobby.id);

        const reply = await clientEvents.waitFor("message");
        assert.deepEqual(reply.message, { to: "lobby-client" });
    } finally {
        if(joined) {
            joined.close();
        }

        if(lobby) {
            lobby.close();
        }

        await ioServer.close();
        await relay.close();
    }
});

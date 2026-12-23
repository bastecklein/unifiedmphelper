import { createServer as createHttpServer } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import { Server as SocketIOServerIO } from "socket.io";
import { io as lobbyIo } from "socket.io-client";
import { guid } from "common-helpers";
import { CONFIG } from "./config.js";
import { sendMessage } from "./messaging.js";
import { onMessageFromRtc } from "./protocol.js";
import { normalizeEndpoints } from "./utils.js";

const {
    DEF_PING_INTERVAL,
    SIO_EVENT
} = CONFIG;

export class SocketIOServer {

    constructor(options = {}) {
        this.options = options;

        this.id = options.id || guid();
        this.isLocal = true;

        this.active = false;
        this.connected = false;

        this.listener = options.listener || null;
        this.extras = options.extras || null;

        this.clients = {};
        this.incomingBuffers = {};

        this.io = null;
        this.httpServer = options.httpServer || null;
        this.ownsHttpServer = !options.httpServer;
        this.host = options.host || "0.0.0.0";
        this.port = options.port || 0;

        this.publicEndpoint = options.publicEndpoint || options.endpoint || null;
        this.endpoint = this.publicEndpoint;
        this.endpoints = normalizeEndpoints(this.endpoint);

        this.autoApprove = options.autoApprove === true;

        this.pingInterval = options.pingInterval != null ? options.pingInterval : DEF_PING_INTERVAL;
        this.pingTimeoutCount = options.pingTimeoutCount != null ? options.pingTimeoutCount : 10;
        this.pingTimer = null;

        this.lobbyOptions = options.lobby || null;
        this.lobbySocket = null;
        this.lobbyConnected = false;
        this.lobbyReady = null;
        this.resolveLobbyReady = null;
    }

    async start() {
        if(this.active) {
            return this;
        }

        if(!this.httpServer) {
            this.httpServer = this.createHttpServer();
        }

        const needsListen = !this.options.httpServer || !this.httpServer.listening;

        if(needsListen) {
            await listenHttpServer(this.httpServer, this.port, this.host);
        }

        const address = this.httpServer.address();

        if(address && typeof address === "object") {
            this.port = address.port;
        }

        if(!this.endpoint) {
            this.endpoint = "ws://127.0.0.1:" + this.port;
        }

        this.endpoints = normalizeEndpoints(this.endpoint);

        const ioOptions = Object.assign({
            serveClient: false,
            cors: {
                origin: true,
                methods: ["GET", "POST"],
                credentials: false
            }
        }, this.options.ioOptions || {});

        this.io = new SocketIOServerIO(this.httpServer, ioOptions);
        this.io.on("connection", (socket) => {
            this.handleSocketConnection(socket);
        });

        this.active = true;
        this.connected = true;

        if(this.pingInterval > 0) {
            this.schedulePing();
        }

        if(this.lobbyOptions && this.lobbyOptions.name && this.lobbyOptions.signalingServer) {
            this.lobbyReady = new Promise((resolve) => {
                this.resolveLobbyReady = resolve;
            });
            this.startLobby();
        }

        return this;
    }

    createHttpServer() {
        const tls = this.options.tls;

        if(tls && tls.key && tls.cert) {
            return createHttpsServer({
                key: tls.key,
                cert: tls.cert
            });
        }

        return createHttpServer();
    }

    handleSocketConnection(socket) {
        const auth = (socket.handshake && socket.handshake.auth) || {};
        const query = (socket.handshake && socket.handshake.query) || {};
        const clientId = String(auth.clientId || query.clientId || socket.id);

        const existing = this.clients[clientId];

        if(existing) {
            delete this.clients[clientId];
            delete this.incomingBuffers[clientId];

            if(existing.socket && typeof existing.socket.disconnect === "function") {
                try {
                    existing.socket.disconnect(true);
                } catch(ex) {
                    console.error(ex);
                }
            }
        }

        const client = {
            id: clientId,
            socket: socket,
            type: "sio",
            ip: (socket.handshake && socket.handshake.address) || null,
            curPing: 0,
            lastPing: 0,
            missedPings: 0,
            approved: false,
            queue: [],
            drainScheduled: false
        };

        this.clients[clientId] = client;

        socket.on(SIO_EVENT, (chunk) => {
            if(!this.active) {
                return;
            }

            onMessageFromRtc(this, clientId, chunk).catch((ex) => {
                console.error("Error receiving Socket.IO message:", ex);
            });
        });

        socket.on("disconnect", () => {
            const current = this.clients[clientId];

            if(!current || current.socket !== socket) {
                return;
            }

            delete this.clients[clientId];
            delete this.incomingBuffers[clientId];

            if(this.listener) {
                this.listener("clientDisconnected", clientId);
            }
        });
    }

    approveJoin(remoteId) {
        const client = this.clients[remoteId];

        if(!client) {
            return;
        }

        client.approved = true;
        this.sendMessage("aj", remoteId);
    }

    sendMessage(message, to = null) {
        sendMessage(this, message, to);
    }

    updateExtras(extras) {
        if(extras !== undefined) {
            this.extras = extras;
        }

        this.postLobbyGameInfo();
    }

    getLobbyGameInfo() {
        return {
            id: this.id,
            ex: this.extras,
            cap: {
                sio: this.endpoints.length > 0,
                tcp: false,
                rtc: false,
                rtcp: false
            },
            sio: this.endpoints.slice(),
            t: "online",
            ip: null
        };
    }

    schedulePing() {
        if(!this.active || this.pingInterval <= 0) {
            return;
        }

        this.pingTimer = setTimeout(() => {
            this.pingAll();
        }, this.pingInterval);

        if(this.pingTimer.unref) {
            this.pingTimer.unref();
        }
    }

    pingAll() {
        this.pingTimer = null;

        if(!this.active) {
            return;
        }

        for(const clientId in this.clients) {
            const client = this.clients[clientId];

            if(client.missedPings == 0) {
                client.lastPing = new Date().getTime();
            }

            if(client.missedPings >= this.pingTimeoutCount) {
                if(this.listener) {
                    this.listener("clientPingTimeout", {
                        c: clientId,
                        l: client.lastPing
                    });
                }

                delete this.clients[clientId];
                delete this.incomingBuffers[clientId];

                if(client.socket && typeof client.socket.disconnect === "function") {
                    try {
                        client.socket.disconnect(true);
                    } catch(ex) {
                        console.error(ex);
                    }
                }

                continue;
            }

            client.missedPings++;
            this.sendMessage("s.a.pi", clientId);
        }

        this.schedulePing();
    }

    startLobby() {
        const options = this.lobbyOptions;
        const socketOptions = {};

        if(options.auth) {
            socketOptions.auth = options.auth;
        }

        if(options.secure !== undefined) {
            socketOptions.secure = options.secure;
        }

        const socket = lobbyIo(options.signalingServer, socketOptions);

        this.lobbySocket = socket;

        socket.on("connect", () => {
            if(this.lobbySocket !== socket) {
                return;
            }

            this.lobbyConnected = true;
            socket.emit("joinroom", options.name);

            this.postLobbyGameInfo();

            if(this.listener) {
                this.listener("lobbyConnected");
            }

            if(this.resolveLobbyReady) {
                const resolve = this.resolveLobbyReady;
                this.resolveLobbyReady = null;
                resolve();
            }
        });

        socket.on("message", (message) => {
            if(this.lobbySocket !== socket) {
                return;
            }

            this.handleLobbyMessage(message);
        });

        socket.on("disconnect", () => {
            if(this.lobbySocket !== socket) {
                return;
            }

            this.lobbyConnected = false;

            if(this.listener) {
                this.listener("lobbyDisconnected");
            }
        });
    }

    handleLobbyMessage(message) {
        if(!message || typeof message !== "object") {
            return;
        }

        if(message.m == "pingReq") {
            if(message.d && message.d !== this.id) {
                return;
            }

            if(this.lobbySocket && this.lobbyConnected && message.r) {
                this.lobbySocket.emit("gamemessage", {
                    destination: this.lobbyOptions.name,
                    msg: {
                        m: "pongBack",
                        d: message.r,
                        r: this.id
                    }
                });
            }

            return;
        }

        if(message.m == "roomAnnounce") {
            if(this.listener) {
                this.listener("pingGameInfo");
            }

            this.postLobbyGameInfo();
        }
    }

    postLobbyGameInfo() {
        const socket = this.lobbySocket;

        if(!socket || !this.lobbyConnected || !this.lobbyOptions || !this.lobbyOptions.name) {
            return;
        }

        socket.emit("gamemessage", {
            destination: this.lobbyOptions.name,
            msg: {
                m: "gameInfo",
                d: this.getLobbyGameInfo()
            }
        });
    }

    async close() {
        if(!this.active && !this.io && !this.lobbySocket && !this.httpServer) {
            return;
        }

        this.active = false;
        this.connected = false;

        if(this.pingTimer) {
            clearTimeout(this.pingTimer);
            this.pingTimer = null;
        }

        const lobbySocket = this.lobbySocket;
        this.lobbySocket = null;
        this.lobbyConnected = false;

        if(lobbySocket) {
            try {
                lobbySocket.emit("closeconnection", "");
            } catch(ex) {
                console.error(ex);
            }

            try {
                lobbySocket.close();
            } catch(ex) {
                console.error(ex);
            }
        }

        this.clients = {};
        this.incomingBuffers = {};

        const ioServer = this.io;
        const httpServer = this.httpServer;
        this.io = null;
        this.httpServer = null;

        if(ioServer) {
            await new Promise((resolve) => {
                let settled = false;
                const done = function() {
                    if(!settled) {
                        settled = true;
                        resolve();
                    }
                };

                try {
                    ioServer.close(done);
                } catch(ex) {
                    console.error(ex);
                    done();
                }
            });
        }

        if(this.ownsHttpServer && httpServer && httpServer.listening) {
            await new Promise((resolve) => {
                try {
                    httpServer.close(function() {
                        resolve();
                    });
                } catch(ex) {
                    console.error(ex);
                    resolve();
                }
            });
        }
    }
}

function listenHttpServer(httpServer, port, host) {
    return new Promise((resolve, reject) => {
        const onError = function(error) {
            httpServer.removeListener("listening", onListening);
            reject(error);
        };

        const onListening = function() {
            httpServer.removeListener("error", onError);
            resolve();
        };

        httpServer.once("error", onError);
        httpServer.once("listening", onListening);
        httpServer.listen(port, host);
    });
}

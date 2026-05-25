import { CONFIG } from "./config.js";
import { guid } from "common-helpers";
import { RemoteServer } from "./remote.js";
import { shutDownRemoteClient, postLobbyMessage } from "./commons.js";
import { sendMessage } from "./messaging.js";

const {
    DEF_PING_INTERVAL
} = CONFIG;

let wacUtils = null;

if(typeof window !== "undefined") {
    if(window.wacUtils2) {
        wacUtils = window.wacUtils2;
    }
}

export class LocalServer {

    constructor(lobby) {
        const server = this;

        this.id = guid();

        this.isLocal = true;

        this.active = true;

        // local server is always connected to itself
        this.connected = true;

        this.listener = null;
        this.extras = null;
        this.lobby = lobby;
        this.tcpSocketId = null;

        if(lobby.port) {
            bootUpLANServer(this, lobby.port);
        }

        this.clients = {};

        this.incomingBuffers = {};

        
        
        setTimeout(function() {
            server.pingAll();
        }, DEF_PING_INTERVAL);
    }

    close() {
        closeLocalServer(this);
    }
    
    updateExtras(extras) {
        updateServerExtras(this, extras);
    }

    sendMessage(message, to = null) {
        sendMessage(this, message, to);
    }

    pingAll() {
        pingAll(this);
    }

    approveJoin(remoteId) {
        approveJoin(this, remoteId);
    }
}

function bootUpLANServer(server, port) {
    if(!server || !port) {
        return;
    }

    if(wacUtils) {
        wacUtils.ipcInvoke("createTCPServer", port).then(function(socketId) {
            server.tcpSocketId = socketId;

            const listenerName = "onWACTCPmessage" + socketId;

            wacUtils.setCustomListener(listenerName, function(e, data) {
                if(data && data.type == "message") {
                    const from = data.client || null;
                    const to = data.server || null;
                    const payload = data.data || null;

                    if(to != server.tcpSocketId) {
                        return;
                    }

                    if(!from || !payload) {
                        return;
                    }

                    let client = server.clients[from];

                    if(!client) {
                        client = new RemoteServer();
                        client.id = from;
                        client.lobby = server.lobby;
                        client.listener = server.listener;
                        client.tcpSocketId = server.tcpSocketId;
                        client.type = "tcp";
                        server.clients[from] = client;
                    }
                }
            });
        });
    }
}

function closeLocalServer(server) {

    if(!server) {
        return;
    }

    postLobbyMessage(server.lobby, {
        m: "gameClose",
        d: server.id
    });

    for(let clientId in server.clients) {
        const client = server.clients[clientId];
        shutDownRemoteClient(client.rtc);
    }

    if(server.tcpSocketId) {
        if(wacUtils) {
            wacUtils.ipcInvoke("closeTcpSocket", server.tcpSocketId);
        }
    }

    delete server.lobby.localServers[server.id];

    server.active = false;
    server.listener = null;
    server.clients = {};
}

function updateServerExtras(server, extras) {

    if(!server) {
        return;
    }

    if(extras != undefined) {
        server.extras = extras;
    }

    postLobbyMessage(server.lobby, {
        m: "gameInfo",
        d: {
            id: server.id,
            ex: server.extras,
            cap: {
                sio: false,
                tcp: false,
                rtc: true,
                rtcp: false
            },
            t: "online",
            ip: null
        }
    });
}

function pingAll(server) {
        
    if(!server || !server.active) {
        return;
    }

    const killList = [];

    for(let clientId in server.clients) {
        const client = server.clients[clientId];

        if(client.missedPings == 0) {
            client.lastPing = new Date().getTime();
        }

        if(client.missedPings >= 10) {
            if(server.listener) {
                server.listener("clientPingTimeout", {
                    c: clientId,
                    l: client.lastPing
                });
            }

            killList.push(clientId);

            shutDownRemoteClient(client.rtc);
        }

        client.missedPings++;

        server.sendMessage("s.a.pi", clientId);
    }

    while(killList.length > 0) {
        const kill = killList.pop();
        delete server.clients[kill];
    }

    setTimeout(function() {
        server.pingAll();
    }, DEF_PING_INTERVAL);
}

function approveJoin(server, remoteId) {

    if(!server) {
        return;
    }

    const client = server.clients[remoteId];

    if(!client) {
        return;
    }

    client.approved = true;

    server.sendMessage("aj", remoteId);
}
import { guid } from "common-helpers";
import { io } from "socket.io-client";
import { CONFIG } from "./config.js";
import { bufferReviver } from "./utils.js";
import { processQueueItem } from "./messaging.js";
import { clearMissedReportTimeout, shutDownRemoteClient, postLobbyMessage } from "./commons.js";
import { RemoteServer } from "./remote.js";
import { LocalServer } from "./local.js";
import { getIceServers } from "./ice.js";

const {
    MINUTE,
    MESSAGE_TYPES
} = CONFIG;

let wacUtils = null;
let hasiOSHost = false;
let hasAndroidHost = false;

if(typeof window !== "undefined") {
    if(window.wacUtils2) {
        wacUtils = window.wacUtils2;
    }
}

let lanScanCallbacks = {};

export class GameLobby {

    constructor(options) {

        this.options = options || {};

        this.id = guid();

        this.name = this.options.name || null;
        this.listener = this.options.listener || null;
        this.signalingServer = this.options.signalingServer || null;
        this.auth = this.options.auth || null;
        this.port = this.options.port || 0;

        if(!wacUtils && !hasiOSHost && !hasAndroidHost) {
            this.port = 0;
        }

        this.socket = null;
    
        this.connected = false;
        this.wasClosed = false;

        this.remoteServers = {};
        this.localServers = {};

        this.gameTimeoutChecker = null;

        if(this.name && this.listener && (this.signalingServer || this.port)) {
            this.connect();
        }
    }

    refresh(withReping = false) {
        refreshLobby(this, withReping);
    }

    postCustomData(data) {
        postCustomLobbyData(this, data);
    }

    createServer(listener, useId) {
        return createServer(this, listener, useId);
    }

    joinServer(id, listener) {
        return joinServer(this, id, listener);
    }

    close() {
        closeLobby(this);
    }

    connect() {
        bootUpLobby(this);
    }
}

function refreshLobby(lobby, withReping = false) {

    if(!lobby || !lobby.connected) {
        return;
    }

    if(lobby.socket) {
        postLobbyMessage(lobby, {
            m: "roomAnnounce"
        });
    }
    
    if(lobby.port) {
        if(wacUtils) {

            const scanId = guid();
            const onConnectedName = "onWAClanScanDone" + scanId;
            
            const callback = function() {
                if(wacUtils.removeCustomListener) {
                    wacUtils.removeCustomListener(onConnectedName);
                }

                delete lanScanCallbacks[scanId];
            };

            lanScanCallbacks[scanId] = callback;
            
            wacUtils.setCustomListener(onConnectedName, function(e, scanResult) {

                if(scanResult) {
                    if(callback) {
                        callback(scanResult);
                    }
                } else {
                    if(callback) {
                        callback([]);
                    }
                }
            });

            wacUtils.ipcSend("scanLocalNetwork", {
                port: lobby.port,
                id: scanId
            });
        }
    }

    if(withReping) {
        setTimeout(function() {
            lobby.refresh(true);
        }, 6000);
    }
    
}

function postCustomLobbyData(lobby, data) {

    if(!lobby || !lobby.socket) {
        return;
    }

    postLobbyMessage(lobby, {
        m: "customLobbyData",
        d: data,
        r: lobby.id
    });
}

function createServer(lobby, listener, useId) {

    if(!lobby) {
        return;
    }

    const server = new LocalServer(lobby);

    if(useId) {
        server.id = useId;
    }

    if(listener) {
        server.listener = listener;
    }

    lobby.localServers[server.id] = server;

    return server;
}

function joinServer(lobby, id, listener) {

    if(!lobby) {
        return null;
    }

    const server = lobby.remoteServers[id];

    if(!server) {
        return null;
    }

    if(server.connected) {
        return server;
    }

    server.connect(listener);

    return server;
}

function closeLobby(lobby) {

    if(!lobby) {
        return;
    }

    lobby.wasClosed = true;

    if(lobby.gameTimeoutChecker) {
        clearInterval(lobby.gameTimeoutChecker);
    }

    lobby.gameTimeoutChecker = null;

    for(let cid in lobby.remoteServers) {
        const server = lobby.remoteServers[cid];
        server.close();
    }

    for(let cid in lobby.localServers) {
        const server = lobby.localServers[cid];
        server.close();
    }

    if(lobby.socket) {
        lobby.socket.emit("closeconnection", "");
        lobby.socket.close();
    }
    

    lobby.listener = null;
    lobby.socket = null;
    lobby.connected = false;
}

function getSignalingAuth(lobby) {
    if(lobby && lobby.auth) {
        return lobby.auth;
    }

    if(lobby && lobby.options && lobby.options.aal) {
        const creds = lobby.options.aal.loginCreds;
        const aalObj = lobby.options.aal;

        if(creds && creds.sida && creds.sidb) {
            return {
                sida: creds.sida,
                sidb: creds.sidb,
                sidc: creds.sidc || aalObj.apeAccountKey,
                am: aalObj.apeMarketId
            };
        }
    }

    const active = (typeof globalThis !== "undefined") ? globalThis.__apeAppsAALInstance : null;

    if(active && active.loginCreds && active.loginCreds.sida && active.loginCreds.sidb) {
        return {
            sida: active.loginCreds.sida,
            sidb: active.loginCreds.sidb,
            sidc: active.loginCreds.sidc || active.apeAccountKey,
            am: active.apeMarketId
        };
    }

    return undefined;
}

function bootUpLobby(lobby) {

    if(lobby.connected) {
        return;
    }

    if(lobby.gameTimeoutChecker) {
        clearInterval(lobby.gameTimeoutChecker);
        lobby.gameTimeoutChecker = null;
    }

    if(lobby.socket) {
        lobby.socket.removeAllListeners();
        lobby.socket.close();
        lobby.socket = null;
    }

    if(lobby.signalingServer) {
        const socketOptions = {
            secure: true,
            auth: getSignalingAuth(lobby)
        };

        lobby.socket = io(lobby.signalingServer, socketOptions);
    
        lobby.socket.on("connect",function() {
            onSignalSocketConnect(lobby);
        });
    
        lobby.socket.on("message", function(message) {
            onSignalSocketMessage(lobby, message);
        });
    
        lobby.socket.on("disconnect", function() {
            lobby.connected = false;
    
            if(lobby.listener) {
                lobby.listener("disconnected");
            }
        });
    }

    if(lobby.port && wacUtils) {
        lobby.connected = true;
    }
    
    setTimeout(function() {
        lobby.refresh(true);
    }, 3000);

    lobby.gameTimeoutChecker = setInterval(function() {
        checkForDeadRemotes(lobby);
    }, MINUTE);
}



function onSignalSocketConnect(lobby) {

    if(lobby.wasClosed) {

        if(lobby.socket) {
            lobby.socket.emit("closeconnection", "");
            lobby.socket.close();
        }

        return;
    }

    lobby.connected = true;

    lobby.socket.emit("joinroom", lobby.name);

    if(lobby.listener) {
        lobby.listener("connected", lobby);
    }

    setTimeout(function() {
        postLobbyMessage(lobby, {
            m: "roomAnnounce"
        });
    }, 200);
}

function onSignalSocketMessage(lobby, message) {

    if(lobby.wasClosed) {

        if(lobby.socket) {
            lobby.socket.emit("closeconnection", "");
            lobby.socket.close();
        }

        return;
    }

    if(!message || typeof message !== "object") {
        return;
    }

    const method = message.m;
    const data = message.d;
    const sentBy = message.r;

    if(!method) {
        return;
    }

    if(method == "gameClose") {
        onServerClose(lobby, data);
    }

    if(method == "gameInfo") {
        onRemoteServerInfo(lobby, data);
    }

    if(method == "roomAnnounce") {
        onLobbyInfoRequest(lobby);
    }

    if(method == "pingReq") {
        pongBack(lobby, data, sentBy);
    }

    if(method == "pongBack" && data == lobby.id) {
        onWasPongged(lobby, sentBy);
    }

    if(method == "estRtc") {
        beginPeerConnection(lobby, data, sentBy);
    }

    if(method == "rtcOffer") {
        if(data == lobby.id && message.o) {
            onRTCOffer(lobby, sentBy, message.o);
        }
    }

    if(method == "iceCand" && data == lobby.id && message.i) {
        onServerIce(lobby, sentBy, message.i);
    }

    if(method == "rtcAns" && message.a) {
        onRTCAnswer(lobby, data, sentBy, message.a);
    }

    if(method == "cliIce"  && message.i) {
        onClientIce(lobby, data, sentBy, message.i);
    }
}

function checkForDeadRemotes(lobby) {

    const killList = [];

    for(let cid in lobby.remoteServers) {
        const server = lobby.remoteServers[cid];
        
        if(server.missedReports > 5) {
            killList.push(cid);
        }
    }

    for(let i = 0; i < killList.length; i++) {
        const kill = killList[i];
        onServerClose(lobby, kill);
    }
}

function onServerClose(lobby, serverId) {

    if(lobby.listener) {
        lobby.listener("gameRemoved", serverId);
    }

    const server = lobby.remoteServers[serverId];

    if(server) {
        server.close();
    }

    delete lobby.remoteServers[serverId];   
}

function onRemoteServerInfo(lobby, data) {

    if(!lobby || !data || !data.id) {
        return;
    }

    let server = lobby.remoteServers[data.id];

    if(!server) {
        server = new RemoteServer();
        server.id = data.id;
        server.lobby = lobby;
        lobby.remoteServers[data.id] = server;
    }

    server.reportedData = data;

    server.lastReport = new Date().getTime();

    if(data.ex != undefined) {
        server.ex = data.ex;
    }

    server.ping();
}

function onLobbyInfoRequest(lobby) {
    for(let serverId in lobby.localServers) {
        const server = lobby.localServers[serverId];

        if(server.listener) {
            server.listener("pingGameInfo");
        } else {
            server.updateExtras();
        }
    }
}

function pongBack(lobby, serverId, pongTo) {
    if(lobby.localServers[serverId]) {
        postLobbyMessage(lobby, {
            m: "pongBack", 
            d: pongTo,
            r: serverId
        });
    }
}

function onWasPongged(lobby, serverId) {
    if(lobby.remoteServers[serverId]) {
        const server = lobby.remoteServers[serverId];
        const now = new Date().getTime();

        server.lastReport = now;
        server.missedReports = 0;

        clearMissedReportTimeout(server);

        server.pingRate = Math.round((now - server.pingTime) / 2);

        if(lobby.listener) {
            lobby.listener("gameUpdated", {
                server: server.reportedData,
                pingTime: server.pingTime,
                pingRate: server.pingRate
            });
        }
    }
}

async function beginPeerConnection(lobby, serverId, remoteClient) {
    const server = lobby.localServers[serverId];

    if(!server) {
        return;
    }

    if(server.clients[remoteClient]) {
        shutDownRemoteClient(server.clients[remoteClient].rtc);
        delete server.clients[remoteClient];
    }

    // Resolved before the connection is built: TURN credentials are fetched
    // (and cached) here, falling back to the static STUN list on any failure.
    const iceServers = await getIceServers();

    const client = new RTCPeerConnection({
        iceServers: iceServers
    });

    server.clients[remoteClient] = {
        rtc: client,
        dataChannel: null,
        curPing: 0,
        lastPing: 0,
        missedPings: 0,
        approved: false,
        type: "rtc",
        ip: null,
        queue: [],
        incomingBuffers: {}
    };

    client.onnegotiationneeded = async function() {
        const offer = await client.createOffer();
        await client.setLocalDescription(offer);

        postLobbyMessage(lobby, {
            m: "rtcOffer",
            d: remoteClient,
            r: server.id,
            o: offer
        });
    };

    client.onicecandidate = function(e) {

        if(e && e.candidate) {

            postLobbyMessage(lobby, {
                m: "iceCand",
                d: remoteClient,
                r: serverId,
                i: e.candidate
            });
        }
    };

    client.onconnectionstatechange = function() {
        if(client.connectionState == "disconnected") {
            if(server.listener) {
                server.listener("clientDisconnected", remoteClient);
            }

            shutDownRemoteClient(client);
            delete server.clients[remoteClient];
        }
    };

    const dataChannel = client.createDataChannel("serverChannel");
    dataChannel.binaryType = "arraybuffer";
    dataChannel.bufferedAmountLowThreshold = 1024;

    dataChannel.onbufferedamountlow = function() {

        if(server.clients[remoteClient]) {
            processQueueItem(server.clients[remoteClient]);
        }
    };

    dataChannel.onopen = function() {
        if(server.clients[remoteClient]) {
            server.clients[remoteClient].dataChannel = dataChannel;
        }
    };

    dataChannel.onclose = function() {
        if(server.clients[remoteClient]) {
            server.clients[remoteClient].dataChannel = null;
        }
    };

    dataChannel.onmessage = function(message) {
        if(message && message.data) {
            onMessageFromRtc(server, remoteClient, message.data);
        }
    };
}

async function onRTCOffer(lobby, serverId, offer) {

    const server = lobby.remoteServers[serverId];

    if(!server) {
        return;
    }

    if(server.client) {
        shutDownRemoteClient(server.client);
        server.client = null;
    }

    // Same resolution as the host side above: credentials, or STUN only.
    const iceServers = await getIceServers();

    const client = new RTCPeerConnection({
        iceServers: iceServers
    });

    server.client = client;

    client.onconnectionstatechange = function() {

        if(client.connectionState == "connected") {
            server.connected = true;
        } else {
            server.connected = false;
            server.queue = [];
        }

        if(client.connectionState == "disconnected") {
            if(server.listener) {
                server.listener("serverDisconnected");
            }
        }
    };

    client.onicecandidate = function(e) {

        if(e && e.candidate) {

            postLobbyMessage(lobby, {
                m: "cliIce",
                d: serverId,
                r: lobby.id,
                i: e.candidate
            });
        }
    };

    client.ondatachannel = function(e) {
        const dataChannel = e.channel;

        if(dataChannel) {

            dataChannel.binaryType = "arraybuffer";
            dataChannel.bufferedAmountLowThreshold = 1024;

            dataChannel.onbufferedamountlow = function() {
                if(server) {
                    processQueueItem(server);
                }
                
            };

            dataChannel.onopen = function() {
                server.dataChannel = dataChannel;
                server.sendMessage("rj");
            };

            dataChannel.onclose = function() {
                server.dataChannel = null;
            };

            dataChannel.onmessage = function(message) {
                if(message && message.data) {
                    onMessageFromRtc(server, server.id, message.data);
                }
            };
        }
    };

    await client.setRemoteDescription(offer);
    const answer = await client.createAnswer();
    await client.setLocalDescription(answer);

    postLobbyMessage(lobby, {
        m: "rtcAns",
        d: server.id,
        r: lobby.id,
        a: answer
    });

}

async function onServerIce(lobby, serverId, ice) {
    const server = lobby.remoteServers[serverId];

    if(!server) {
        return;
    }

    const client = server.client;

    if(!client) {
        return;
    }

    try {
        await client.addIceCandidate(ice);
    } catch(ex) {
        console.error(ex);
    }
}

async function onRTCAnswer(lobby, serverId, remoteClient, answer) {
    const server = lobby.localServers[serverId];

    if(!server) {
        return;
    }

    const client = server.clients[remoteClient];

    if(!client) {
        return;
    }

    await client.rtc.setRemoteDescription(answer);
}

async function onClientIce(lobby, serverId, remoteClient, ice) {
    const server = lobby.localServers[serverId];

    if(!server) {
        return;
    }

    const client = server.clients[remoteClient];

    if(!client) {
        return;
    }

    try {
        await client.rtc.addIceCandidate(ice);
    } catch(ex) {
        console.error(ex);
    }
}

async function normalizeRtcChunk(chunk) {
    if(chunk instanceof ArrayBuffer) {
        return chunk;
    }

    if(typeof Blob !== "undefined" && chunk instanceof Blob) {
        return await chunk.arrayBuffer();
    }

    if(ArrayBuffer.isView(chunk)) {
        return chunk.buffer.slice(chunk.byteOffset, chunk.byteOffset + chunk.byteLength);
    }

    return null;
}

async function onMessageFromRtc(server, from, chunk) {
    const normalizedChunk = await normalizeRtcChunk(chunk);

    if(!(normalizedChunk instanceof ArrayBuffer)) {
        console.warn("Received data is not an ArrayBuffer. Ignoring:", chunk);
        return;
    }
    
    if(!server || !server.listener) {
        return;
    }

    // Create or update the buffer for this sender.
    if (!server.incomingBuffers[from]) {
        server.incomingBuffers[from] = { buffer: [], totalLength: null, currentLength: 0, type: null };
    }

    const senderBuffer = server.incomingBuffers[from];

    // If this is the first chunk, extract type and total length.
    if (senderBuffer.totalLength === null) {
        const view = new DataView(normalizedChunk);
        senderBuffer.type = view.getUint8(0); // 0 for JSON/string, 1 for ArrayBuffer
        senderBuffer.totalLength = view.getUint32(1);
        // Add payload starting from byte 5.
        senderBuffer.buffer.push(normalizedChunk.slice(5));
        senderBuffer.currentLength += normalizedChunk.byteLength - 5;
    } else {
        senderBuffer.buffer.push(normalizedChunk);
        senderBuffer.currentLength += normalizedChunk.byteLength;
    }

    // Reassemble if we've received enough data.
    if (senderBuffer.totalLength !== null && senderBuffer.currentLength >= senderBuffer.totalLength) {
        const fullBuffer = new Uint8Array(senderBuffer.totalLength);
        let offset = 0;
        for (const part of senderBuffer.buffer) {
            fullBuffer.set(new Uint8Array(part), offset);
            offset += part.byteLength;
        }
        
        // Process based on type.
        if (senderBuffer.type == MESSAGE_TYPES.STRING || senderBuffer.type == MESSAGE_TYPES.OBJECT) {
            // For JSON/string messages.
            const decoder = new TextDecoder();
            const jsonString = decoder.decode(fullBuffer);

            if(senderBuffer.type == MESSAGE_TYPES.OBJECT) {
                // If it's an object, decode it.
                try {
                    const obj = JSON.parse(jsonString, bufferReviver);
                    handleDecodedMessage(server, from, obj);
                } catch(e) {
                    console.error("Error decoding message:", e);
                }
            } else {
                // If it's a string, handle it directly.
                handleDecodedMessage(server, from, jsonString);
            }
        } else if (senderBuffer.type === MESSAGE_TYPES.ARRAY_BUFFER) {
            // For raw ArrayBuffer messages.
            handleDecodedMessage(server, from, fullBuffer.buffer);
        }
        delete server.incomingBuffers[from];
    }
}

function handleDecodedMessage(server, from, message) {
    if(server.isLocal) {
        if(message == "rj") {
            if(server.listener) {
                server.listener("joinRequest", from);
            }

            return;
        }

        if(message == "c.dc.sd") {
            const client = server.clients[from];

            if(client) {
                shutDownRemoteClient(client.rtc);
                delete server.clients[from];

                if(server.listener) {
                    server.listener("clientDisconnected", from);
                }
            }

            return;
        }

        if(message == "s.a.po") {
            const client = server.clients[from];

            if(client) {
                const now = new Date().getTime();

                client.curPing = now - client.lastPing;
                client.missedPings = 0;

                if(server.listener) {
                    server.listener("clientPingUpdate", {
                        c: from, 
                        p: client.curPing
                    });
                }
            }

            return;
        }
    } else {
        if(message == "aj") {
            server.status = "idle";

            if(server.listener) {
                server.listener("joinApproved", from);
            }

            return;
        }

        if(message == "s.a.pi") {
            server.sendMessage("s.a.po");
            return;
        }
    }

    if(server.listener) {
        server.listener("message", {
            gameId: server.id, 
            remoteId: from, 
            message: message
        });
    }
}
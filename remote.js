import { guid } from "common-helpers";
import { io } from "socket.io-client";
import { CONFIG } from "./config.js";
import { sendMessage } from "./messaging.js";
import { clearMissedReportTimeout, shutDownRemoteClient, postLobbyMessage } from "./commons.js";
import { normalizeEndpoints } from "./utils.js";
import { onMessageFromRtc } from "./protocol.js";

const {
    SECOND,
    SIO_EVENT
} = CONFIG;

export class RemoteServer {

    constructor() {
        this.id = null;
        this.extras = null;
        this.reportedData = null;
        this.lobby = null;

        this.isLocal = false;

        this.lastReport = new Date().getTime();
        this.pingTime = 0;
        this.pingRate = 0;
        this.missedReports = 0;
        this.missedReportTimeout = null;
        this.active = true;

        this.listener = null;
        this.connected = false;
        this.status = "idle";
        this.type = "rtc";

        this.client = null;
        this.dataChannel = null;
        this.queue = [];
        this.drainScheduled = false;

        this.socket = null;
        this.sioEndpoints = [];
        this.clientId = null;
        this.connectionOptions = null;
        this.closing = false;

        this.incomingBuffers = {};
    }

    ping() {
        pingServer(this);
    }

    connect(listener) {
        if(this.sioEndpoints && this.sioEndpoints.length > 0) {
            connectSocketIO(this, listener);
            return;
        }

        connectToServer(this, listener);
    }

    sendMessage(message, to = null) {
        sendMessage(this, message, to);
    }

    close() {
        closeRemoteServer(this);
    }
}

function pingServer(server) {

    if(!server || !server.active || !server.lobby) {
        return;
    }

    clearMissedReportTimeout(server);

    server.pingTime = new Date().getTime();
    server.missedReports++;

    postLobbyMessage(server.lobby, {
        m: "pingReq",
        d: server.id,
        r: server.lobby.id
    });

    server.missedReportTimeout = setTimeout(function() {
        server.ping();
    }, SECOND * 5);
}

function connectToServer(server, listener) {

    if(!server || !server.active || !server.lobby) {
        return;
    }

    server.listener = listener;
    server.connected = false;
    server.type = "rtc";

    server.status = "connecting";

    postLobbyMessage(server.lobby, {
        m: "estRtc",
        d: server.id,
        r: server.lobby.id
    });
}

function connectSocketIO(server, listener) {
    if(!server || !server.active) {
        return;
    }

    const endpoint = server.sioEndpoints[0];

    if(!endpoint) {
        return;
    }

    const options = server.connectionOptions || {};
    const clientId = server.clientId || (server.lobby && server.lobby.id) || options.clientId || guid();

    server.clientId = clientId;
    server.listener = listener;
    server.connected = false;
    server.type = "sio";
    server.status = "connecting";
    server.closing = false;

    if(server.socket) {
        const previousSocket = server.socket;
        server.socket = null;
        try {
            previousSocket.disconnect();
        } catch(ex) {
            console.error(ex);
        }
    }

    const socketOptions = {
        auth: Object.assign({}, options.auth || {}, { clientId: clientId }),
        forceNew: true,
        reconnection: options.reconnection === true
    };

    if(options.transports) {
        socketOptions.transports = options.transports;
    }

    if(options.path) {
        socketOptions.path = options.path;
    }

    const socket = io(endpoint, socketOptions);

    server.socket = socket;

    socket.on("connect", function() {
        if(!server.active || server.socket !== socket) {
            return;
        }

        server.connected = true;
        server.sendMessage("rj");
    });

    socket.on(SIO_EVENT, function(chunk) {
        if(server.socket !== socket) {
            return;
        }

        onMessageFromRtc(server, server.id, chunk).catch(function(ex) {
            console.error("Error receiving Socket.IO message:", ex);
        });
    });

    socket.on("disconnect", function() {
        if(server.socket !== socket) {
            return;
        }

        const wasConnected = server.connected;

        server.connected = false;
        server.queue = [];

        if(server.closing) {
            return;
        }

        if(wasConnected && server.listener) {
            server.listener("serverDisconnected");
        }
    });

    socket.on("connect_error", function(error) {
        if(server.socket !== socket || server.closing) {
            return;
        }

        if(server.listener) {
            server.listener("connectionError", error);
        }
    });
}

function closeRemoteServer(server) {

    if(!server) {
        return;
    }

    clearMissedReportTimeout(server);

    if(server.socket) {
        server.closing = true;
        server.queue = [];
        const socket = server.socket;
        server.socket = null;

        try {
            socket.disconnect();
        } catch(ex) {
            console.error(ex);
        }
    } else {
        server.sendMessage("c.dc.sd");
    }

    shutDownRemoteClient(server.client);

    server.active = false;
    server.connected = false;
    server.listener = null;
    server.client = null;
    server.dataChannel = null;
    server.queue = [];
    server.closing = false;
}

export function connectToServerAddress(endpoint, listener, options = {}) {
    const endpoints = normalizeEndpoints(endpoint);

    if(endpoints.length === 0) {
        return null;
    }

    const server = new RemoteServer();

    server.id = options.id || endpoints[0];
    server.sioEndpoints = endpoints;
    server.clientId = options.clientId || null;
    server.connectionOptions = options;
    server.reportedData = {
        id: server.id,
        cap: {
            sio: true,
            tcp: false,
            rtc: false,
            rtcp: false
        },
        sio: endpoints
    };

    server.connect(listener);

    return server;
}

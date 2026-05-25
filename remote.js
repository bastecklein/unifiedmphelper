import { CONFIG } from "./config.js";
import { sendMessage } from "./messaging.js";
import { clearMissedReportTimeout, shutDownRemoteClient, postLobbyMessage } from "./commons.js";

const {
    SECOND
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

        this.incomingBuffers = {};
    }

    ping() {
        pingServer(this);
    }

    connect(listener) {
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

    server.status = "connecting";

    postLobbyMessage(server.lobby, {
        m: "estRtc",
        d: server.id,
        r: server.lobby.id
    });
}

function closeRemoteServer(server) {

    if(!server) {
        return;
    }

    server.sendMessage("c.dc.sd");
    clearMissedReportTimeout(server);

    shutDownRemoteClient(server.client);   

    server.active = false;
    server.connected = false;
    server.listener = null;
    server.client = null;
    server.dataChannel = null;
    server.queue = [];
}
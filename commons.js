export function clearMissedReportTimeout(server) {
    if(server.missedReportTimeout) {
        clearTimeout(server.missedReportTimeout);
    }

    server.missedReportTimeout = null;
}

export function shutDownRemoteClient(rtcConnection) {
    if(rtcConnection) {
        try {
            rtcConnection.close();
        } catch(ex) {
            console.error(ex);
        }
    }
}

export function postLobbyMessage(lobby, data) {
    if(!lobby || !lobby.name || !lobby.listener || !lobby.socket) {
        return;
    }

    lobby.socket.emit("gamemessage", {
        destination: lobby.name,
        msg: data
    });
}
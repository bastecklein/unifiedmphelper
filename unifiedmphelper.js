import commonHelpers from "common-helpers";
import { GameLobby } from "./lobby.js";
import { LocalServer } from "./local.js";
import { RemoteServer, connectToServerAddress } from "./remote.js";
import { setTurnCredentialUrl, getTurnCredentialUrl, getIceServers, warmIceServers } from "./ice.js";

let clientUid = null;

if(typeof localStorage === "undefined") {
    clientUid = commonHelpers.guid(); 
} else {
    clientUid = localStorage.getItem("umph-client-uid-v2");

    if(!clientUid || clientUid == "0" || clientUid.trim().length == 0) {
        clientUid = commonHelpers.guid();
        localStorage.setItem("umph-client-uid-v2", clientUid);
    }
}

export { GameLobby } from "./lobby.js";
export { LocalServer } from "./local.js";
export { RemoteServer, connectToServerAddress } from "./remote.js";
export { setTurnCredentialUrl, getTurnCredentialUrl, getIceServers, warmIceServers };

export function getClientId() {
    return clientUid;
}

export default {
    GameLobby,
    LocalServer,
    RemoteServer,
    connectToServerAddress,
    getClientId,
    setTurnCredentialUrl,
    getTurnCredentialUrl,
    getIceServers,
    warmIceServers
};
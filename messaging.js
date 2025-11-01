import { CONFIG } from "./config.js";
import { bufferReplacer, encodeLanSocketPacketBinary, isWrapped, wrapArrayBufferWithHeader, chunkArrayBuffer } from "./utils.js";

const {
    QUEUE_THRESH,
    MESSAGE_TYPES,
    RTC_CHUNK_SIZE
} = CONFIG;

export function sendMessage(server, message, to = null) {

    if(!server || !server.connected) {
        return;
    }

    let sendData = null;
    let chunks = [];
    let useStrType = MESSAGE_TYPES.STRING;

    if(!message) {
        return;
    }

    // If message is an object (except ArrayBuffer), stringify it.
    if (typeof message === "object" && !(message instanceof ArrayBuffer)) {
        message = JSON.stringify(message, bufferReplacer);
        useStrType = MESSAGE_TYPES.OBJECT;
    }
    
    // If string, encode it (will be wrapped with type indicator 0).
    if (typeof message === "string") {
        message = encodeLanSocketPacketBinary(message, useStrType);
    }
    
    // If it's an ArrayBuffer, wrap it if not already wrapped (with type indicator 1).
    if (message instanceof ArrayBuffer && !isWrapped(message)) {
        message = wrapArrayBufferWithHeader(message);
    }

    try {
        sendData = message;
        chunks = chunkArrayBuffer(sendData, RTC_CHUNK_SIZE);
    } catch(ex) {
        console.error(ex);
        return;
    }

    if(server.isLocal && !to) {
        for(let cid in server.clients) {
            const client = server.clients[cid];
            const sendTo = client.dataChannel;

            if(!sendTo) {
                continue;
            }

            for(let i = 0; i < chunks.length; i++) {
                const cd = chunks[i];
                client.queue.push(cd);
            }

            processQueueItem(client);
        }
    } else {
        let sendTo = null;
        let sendServer = server;

        if(!server.isLocal) {
            sendTo = server.dataChannel;
        } else {
            const hold = server.clients[to];

            if(hold) {
                sendServer = hold;
                sendTo = hold.dataChannel;
            }
        }

        if(sendTo) {

            for(let i = 0; i < chunks.length; i++) {
                const cd = chunks[i];
                sendServer.queue.push(cd);

            }

            processQueueItem(sendServer);
        }
    }
}

export function processQueueItem(client) {
    if(!client.dataChannel || !client.queue || client.queue.length == 0) {
        return;
    }

    if(client.dataChannel.bufferedAmount > QUEUE_THRESH) {
        if("requestIdleCallback" in window) {
            requestIdleCallback(function() {
                processQueueItem(client);
            });
        } else {
            setTimeout(function() {
                processQueueItem(client);
            }, 50);
        }

        return;
    }

    const nextMsg = client.queue.shift();

    client.dataChannel.send(nextMsg);

    if("requestIdleCallback" in window) {
        requestIdleCallback(function() {
            processQueueItem(client);
        });
    } else {
        setTimeout(function() {
            processQueueItem(client);
        }, 0);
    }
}
import { CONFIG } from "./config.js";
import { bufferReplacer, encodeLanSocketPacketBinary, isWrapped, wrapArrayBufferWithHeader, chunkArrayBuffer } from "./utils.js";

const {
    QUEUE_THRESH,
    MESSAGE_TYPES,
    RTC_CHUNK_SIZE,
    SIO_EVENT
} = CONFIG;

export function sendMessage(server, message, to = null) {

    if(!server || !server.connected) {
        return;
    }

    let chunks;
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
        chunks = chunkArrayBuffer(message, RTC_CHUNK_SIZE);
    } catch(ex) {
        console.error(ex);
        return;
    }

    if(server.isLocal && !to) {
        for(let cid in server.clients) {
            queueChunks(server.clients[cid], chunks);
        }
    } else if(server.isLocal) {
        queueChunks(server.clients[to], chunks);
    } else {
        queueChunks(server, chunks);
    }
}

function hasOpenTransport(target) {
    if(!target) {
        return false;
    }

    if(target.socket) {
        return target.socket.connected === true;
    }

    return !!target.dataChannel;
}

function queueChunks(target, chunks) {
    if(!target || !chunks || chunks.length === 0 || !hasOpenTransport(target)) {
        return;
    }

    if(!target.queue) {
        target.queue = [];
    }

    for(let i = 0; i < chunks.length; i++) {
        target.queue.push(chunks[i]);
    }

    processQueueItem(target);
}

function scheduleQueueDrain(client, delay = 0) {
    if(client.drainScheduled) {
        return;
    }

    client.drainScheduled = true;

    const run = function() {
        client.drainScheduled = false;
        processQueueItem(client);
    };

    if(delay === 0 && typeof globalThis.requestIdleCallback === "function") {
        globalThis.requestIdleCallback(run);
    } else {
        setTimeout(run, delay);
    }
}

export function processQueueItem(client) {
    if(!client || !client.queue || client.queue.length === 0) {
        return;
    }

    if(client.socket) {
        if(client.socket.connected !== true) {
            return;
        }

        const nextMsg = client.queue.shift();

        try {
            client.socket.emit(SIO_EVENT, nextMsg);
        } catch(ex) {
            console.error(ex);
            return;
        }

        if(client.queue.length > 0) {
            scheduleQueueDrain(client, 0);
        }

        return;
    }

    if(!client.dataChannel) {
        return;
    }

    if(client.dataChannel.bufferedAmount > QUEUE_THRESH) {
        scheduleQueueDrain(client, 50);
        return;
    }

    const nextMsg = client.queue.shift();

    client.dataChannel.send(nextMsg);

    if(client.queue.length > 0) {
        scheduleQueueDrain(client, 0);
    }
}

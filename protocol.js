import { CONFIG } from "./config.js";
import { bufferReviver } from "./utils.js";
import { shutDownRemoteClient } from "./commons.js";

const {
    MESSAGE_TYPES
} = CONFIG;

export async function normalizeIncomingChunk(chunk) {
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

export async function onMessageFromRtc(server, from, chunk) {
    const normalizedChunk = await normalizeIncomingChunk(chunk);

    if(!(normalizedChunk instanceof ArrayBuffer)) {
        console.warn("Received data is not an ArrayBuffer. Ignoring:", chunk);
        return;
    }

    if(!server) {
        return;
    }

    if(!server.incomingBuffers) {
        server.incomingBuffers = {};
    }

    // Create or update the buffer for this sender.
    if (!server.incomingBuffers[from]) {
        server.incomingBuffers[from] = { buffer: [], totalLength: null, currentLength: 0, type: null };
    }

    const senderBuffer = server.incomingBuffers[from];

    if(normalizedChunk.byteLength < 5) {
        console.warn("Received UMP chunk is too short. Ignoring:", normalizedChunk.byteLength);
        delete server.incomingBuffers[from];
        return;
    }

    // If this is the first chunk, extract type and total length.
    if (senderBuffer.totalLength === null) {
        const view = new DataView(normalizedChunk);
        senderBuffer.type = view.getUint8(0);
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
            const decoder = new TextDecoder();
            const jsonString = decoder.decode(fullBuffer);

            if(senderBuffer.type == MESSAGE_TYPES.OBJECT) {
                try {
                    const obj = JSON.parse(jsonString, bufferReviver);
                    handleDecodedMessage(server, from, obj);
                } catch(e) {
                    console.error("Error decoding message:", e);
                }
            } else {
                handleDecodedMessage(server, from, jsonString);
            }
        } else if (senderBuffer.type === MESSAGE_TYPES.ARRAY_BUFFER) {
            handleDecodedMessage(server, from, fullBuffer.buffer);
        }
        delete server.incomingBuffers[from];
    }
}

function closeClientConnection(client) {
    if(!client) {
        return;
    }

    if(client.rtc) {
        shutDownRemoteClient(client.rtc);
    }

    if(client.socket && typeof client.socket.disconnect === "function") {
        try {
            client.socket.disconnect(true);
        } catch(ex) {
            console.error(ex);
        }
    }
}

export function handleDecodedMessage(server, from, message) {
    if(server.isLocal) {
        if(message == "rj") {
            if(server.autoApprove && typeof server.approveJoin === "function") {
                server.approveJoin(from);
            } else if(server.listener) {
                server.listener("joinRequest", from);
            }

            return;
        }

        if(message == "c.dc.sd") {
            const client = server.clients[from];

            if(client) {
                delete server.clients[from];
                delete server.incomingBuffers[from];
                closeClientConnection(client);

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

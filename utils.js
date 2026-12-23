import { CONFIG } from "./config.js";

const {
    MESSAGE_TYPES
} = CONFIG;

// Converts an ArrayBuffer to a base64 string.
export function arrayBufferToBase64(buffer) {
    const uint8 = new Uint8Array(buffer);
    let binary = "";
    for (let i = 0; i < uint8.length; i++) {
        binary += String.fromCharCode(uint8[i]);
    }
    return btoa(binary);
}

// Converts a base64 string back to an ArrayBuffer.
export function base64ToArrayBuffer(base64) {
    const binary = atob(base64);
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
        bytes[i] = binary.charCodeAt(i);
    }
    return bytes.buffer;
}

// JSON replacer that encodes ArrayBuffers.
export function bufferReplacer(key, value) {
    if(value instanceof ArrayBuffer) {
        return {
            __type: "ArrayBuffer",
            data: arrayBufferToBase64(value)
        };
    }
    return value;
}

// JSON reviver that decodes base64 strings to ArrayBuffers.
export function bufferReviver(key, value) {
    if(value && value.__type === "ArrayBuffer" && typeof value.data === "string"){
        return base64ToArrayBuffer(value.data);
    }
    return value;
}

export function chunkArrayBuffer(buffer, chunkSize) {
    const result = [];
    const view = new Uint8Array(buffer);
    for (let i = 0; i < view.length; i += chunkSize) {
        // buffer.slice() returns a new ArrayBuffer
        result.push(buffer.slice(i, i + chunkSize));
    }
    return result;
}

// Modified encode function for string/JSON messages.
export function encodeLanSocketPacketBinary(jsonString, type) {
    const encoder = new TextEncoder();
    const payload = encoder.encode(jsonString);
    return wrapMessageWithHeader(payload, type);
}

// Modified wrap function for raw ArrayBuffer messages.
export function wrapArrayBufferWithHeader(buffer) {
    return wrapMessageWithHeader(new Uint8Array(buffer), MESSAGE_TYPES.ARRAY_BUFFER);
}

export function isWrapped(buffer) {
    // Must be an ArrayBuffer and at least 5 bytes (header)
    if (!(buffer instanceof ArrayBuffer) || buffer.byteLength < 5) {
        return false;
    }

    const view = new DataView(buffer);
    const type = view.getUint8(0);
    // Check that type is within expected values (0 for string/JSON, 1 for object, 2 for raw ArrayBuffer)
    if (type !== 0 && type !== 1 && type !== 2) {
        return false;
    }

    const payloadLength = view.getUint32(1);
    // Expect the total length to be header (5 bytes) plus the payload length.
    if (payloadLength !== buffer.byteLength - 5) {
        return false;
    }

    return true;
}

export function wrapMessageWithHeader(buffer, type) {
    // Create a 5-byte header: 1 byte for type, 4 bytes for payload length.
    const header = new ArrayBuffer(5);
    const headerView = new DataView(header);
    headerView.setUint8(0, type);
    headerView.setUint32(1, buffer.byteLength);
    const combined = new Uint8Array(5 + buffer.byteLength);
    combined.set(new Uint8Array(header), 0);
    combined.set(new Uint8Array(buffer), 5);
    return combined.buffer;
}

export function normalizeEndpoints(value) {
    const list = Array.isArray(value) ? value : (typeof value === "string" ? [value] : []);
    const result = [];

    for(let i = 0; i < list.length; i++) {
        const item = list[i];

        if(typeof item !== "string") {
            continue;
        }

        const trimmed = item.trim();

        if(trimmed.length > 0 && result.indexOf(trimmed) === -1) {
            result.push(trimmed);
        }
    }

    return result;
}

export function getSocketIOEndpoints(data) {
    if(!data) {
        return [];
    }

    let source = data.sio;

    if(source === undefined && data.ep) {
        source = data.ep.sio;
    }

    return normalizeEndpoints(source);
}
import test from "node:test";
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { CONFIG } from "../config.js";
import {
    arrayBufferToBase64,
    base64ToArrayBuffer,
    bufferReplacer,
    bufferReviver,
    chunkArrayBuffer,
    encodeLanSocketPacketBinary,
    isWrapped,
    wrapArrayBufferWithHeader,
    wrapMessageWithHeader,
    normalizeEndpoints,
    getSocketIOEndpoints
} from "../utils.js";

if(typeof globalThis.btoa === "undefined") {
    globalThis.btoa = function(str) {
        return Buffer.from(str, "binary").toString("base64");
    };
}

if(typeof globalThis.atob === "undefined") {
    globalThis.atob = function(str) {
        return Buffer.from(str, "base64").toString("binary");
    };
}

function toArrayBuffer(bytes) {
    return Uint8Array.from(bytes).buffer;
}

test("base64 roundtrip for ArrayBuffer", function() {
    const original = toArrayBuffer([1, 2, 3, 254, 255]);
    const encoded = arrayBufferToBase64(original);
    const decoded = base64ToArrayBuffer(encoded);

    assert.deepEqual(Array.from(new Uint8Array(decoded)), [1, 2, 3, 254, 255]);
});

test("bufferReplacer/bufferReviver preserve ArrayBuffer payloads", function() {
    const payload = {
        t: "msg",
        data: toArrayBuffer([10, 20, 30])
    };

    const json = JSON.stringify(payload, bufferReplacer);
    const restored = JSON.parse(json, bufferReviver);

    assert.equal(restored.t, "msg");
    assert.ok(restored.data instanceof ArrayBuffer);
    assert.deepEqual(Array.from(new Uint8Array(restored.data)), [10, 20, 30]);
});

test("wrapMessageWithHeader and isWrapped validate expected packet shape", function() {
    const body = new TextEncoder().encode("hello");
    const wrapped = wrapMessageWithHeader(body, CONFIG.MESSAGE_TYPES.STRING);

    assert.equal(isWrapped(wrapped), true);

    const header = new DataView(wrapped);
    assert.equal(header.getUint8(0), CONFIG.MESSAGE_TYPES.STRING);
    assert.equal(header.getUint32(1), body.byteLength);
});

test("encodeLanSocketPacketBinary creates decodable wrapped payload", function() {
    const packet = encodeLanSocketPacketBinary("ping", CONFIG.MESSAGE_TYPES.STRING);

    assert.equal(isWrapped(packet), true);

    const payload = new Uint8Array(packet.slice(5));
    const decoded = new TextDecoder().decode(payload);

    assert.equal(decoded, "ping");
});

test("wrapArrayBufferWithHeader marks payload as ARRAY_BUFFER", function() {
    const packet = wrapArrayBufferWithHeader(toArrayBuffer([7, 8, 9]));

    assert.equal(isWrapped(packet), true);

    const header = new DataView(packet);
    assert.equal(header.getUint8(0), CONFIG.MESSAGE_TYPES.ARRAY_BUFFER);
    assert.equal(header.getUint32(1), 3);
});

test("chunkArrayBuffer splits payload into expected chunk sizes", function() {
    const source = toArrayBuffer([1, 2, 3, 4, 5, 6, 7]);
    const chunks = chunkArrayBuffer(source, 3);

    assert.equal(chunks.length, 3);
    assert.deepEqual(Array.from(new Uint8Array(chunks[0])), [1, 2, 3]);
    assert.deepEqual(Array.from(new Uint8Array(chunks[1])), [4, 5, 6]);
    assert.deepEqual(Array.from(new Uint8Array(chunks[2])), [7]);
});

test("normalizeEndpoints accepts strings and arrays and removes duplicates", function() {
    assert.deepEqual(normalizeEndpoints(" ws://a.example "), ["ws://a.example"]);
    assert.deepEqual(normalizeEndpoints(["ws://a.example", " ws://a.example ", "", null, "wss://b.example"]), ["ws://a.example", "wss://b.example"]);
    assert.deepEqual(normalizeEndpoints(null), []);
});

test("getSocketIOEndpoints reads sio or ep.sio from gameInfo", function() {
    assert.deepEqual(getSocketIOEndpoints({ sio: ["wss://a.example"] }), ["wss://a.example"]);
    assert.deepEqual(getSocketIOEndpoints({ ep: { sio: "wss://b.example" } }), ["wss://b.example"]);
    assert.deepEqual(getSocketIOEndpoints({}), []);
});

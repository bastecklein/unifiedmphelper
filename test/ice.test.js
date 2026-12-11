import test from "node:test";
import assert from "node:assert/strict";
import { CONFIG } from "../config.js";
import { setTurnCredentialUrl, getTurnCredentialUrl, getIceServers } from "../ice.js";

const { USE_ICE_SERVERS } = CONFIG;

const TURN_SERVERS = [
    { urls: "turn:turn.example.com:3478?transport=udp", username: "123:abc", credential: "sig" },
    { urls: "turns:turn.example.com:5349", username: "123:abc", credential: "sig" }
];

function withFetch(impl, fn) {
    const original = globalThis.fetch;
    globalThis.fetch = impl;

    return Promise.resolve()
        .then(fn)
        .finally(function() {
            globalThis.fetch = original;
        });
}

function jsonResponse(body, status) {
    return Promise.resolve({
        ok: (status || 200) < 400,
        status: status || 200,
        json: function() { return Promise.resolve(body); }
    });
}

test.afterEach(function() {
    setTurnCredentialUrl(null);
});

test("TURN is enabled by default from CONFIG (no app opt-in required)", function() {
    // Runs before any afterEach has reset state.
    assert.equal(getTurnCredentialUrl(), CONFIG.TURN_CREDENTIALS_URL);
    assert.equal(typeof CONFIG.TURN_CREDENTIALS_URL, "string");
    assert.ok(CONFIG.TURN_CREDENTIALS_URL.startsWith("https://"));
});

test("explicitly disabled: resolves to the static STUN list", async function() {
    setTurnCredentialUrl(null);

    const servers = await getIceServers();

    assert.equal(getTurnCredentialUrl(), null);
    assert.deepEqual(servers, USE_ICE_SERVERS);
});

test("configured: returns the endpoint's ICE servers", async function() {
    setTurnCredentialUrl("https://turn.example.com/creds.php");

    await withFetch(function() {
        return jsonResponse({ ttl: 3600, iceServers: TURN_SERVERS });
    }, async function() {
        const servers = await getIceServers();
        assert.deepEqual(servers, TURN_SERVERS);
    });
});

test("caches within the declared TTL (one fetch for repeated calls)", async function() {
    setTurnCredentialUrl("https://turn.example.com/creds.php");

    let calls = 0;

    await withFetch(function() {
        calls++;
        return jsonResponse({ ttl: 3600, iceServers: TURN_SERVERS });
    }, async function() {
        const a = await getIceServers();
        const b = await getIceServers();
        const c = await getIceServers();

        assert.equal(calls, 1, "should fetch once and reuse the cached list");
        assert.deepEqual(a, TURN_SERVERS);
        assert.deepEqual(b, TURN_SERVERS);
        assert.deepEqual(c, TURN_SERVERS);
    });
});

test("concurrent calls share one in-flight request", async function() {
    setTurnCredentialUrl("https://turn.example.com/creds.php");

    let calls = 0;

    await withFetch(function() {
        calls++;
        return jsonResponse({ ttl: 3600, iceServers: TURN_SERVERS });
    }, async function() {
        await Promise.all([getIceServers(), getIceServers(), getIceServers()]);
        assert.equal(calls, 1);
    });
});

test("HTTP error falls back to the static STUN list and does not throw", async function() {
    setTurnCredentialUrl("https://turn.example.com/creds.php");

    await withFetch(function() {
        return jsonResponse(null, 500);
    }, async function() {
        const servers = await getIceServers();
        assert.deepEqual(servers, USE_ICE_SERVERS);
    });
});

test("network rejection falls back to the static STUN list", async function() {
    setTurnCredentialUrl("https://turn.example.com/creds.php");

    await withFetch(function() {
        return Promise.reject(new Error("boom"));
    }, async function() {
        const servers = await getIceServers();
        assert.deepEqual(servers, USE_ICE_SERVERS);
    });
});

test("malformed payload falls back to the static STUN list", async function() {
    setTurnCredentialUrl("https://turn.example.com/creds.php");

    await withFetch(function() {
        return jsonResponse({ nope: true });
    }, async function() {
        const servers = await getIceServers();
        assert.deepEqual(servers, USE_ICE_SERVERS);
    });
});

test("entries without urls are filtered out; empty result falls back", async function() {
    setTurnCredentialUrl("https://turn.example.com/creds.php");

    await withFetch(function() {
        return jsonResponse({ iceServers: [{ username: "x" }, { urls: "" }] });
    }, async function() {
        const servers = await getIceServers();
        assert.deepEqual(servers, USE_ICE_SERVERS);
    });
});

test("changing the URL drops the cached list", async function() {
    setTurnCredentialUrl("https://turn.example.com/one.php");

    let calls = 0;

    await withFetch(function() {
        calls++;
        return jsonResponse({ ttl: 3600, iceServers: TURN_SERVERS });
    }, async function() {
        await getIceServers();
        assert.equal(calls, 1);

        setTurnCredentialUrl("https://turn.example.com/two.php");
        await getIceServers();
        assert.equal(calls, 2, "a new endpoint must not serve the old cache");
    });
});

import { CONFIG } from "./config.js";

const { USE_ICE_SERVERS, TURN_CREDENTIALS_URL } = CONFIG;

/*
 * ICE server resolution, including optional TURN credentials.
 *
 * Why this is async and cached
 * ----------------------------
 * A TURN relay needs credentials, and shipping a static TURN password inside a
 * client bundle publishes it to the world — anyone could then relay their own
 * traffic through the server. The standard answer is coturn's "REST API" mode:
 * the client asks an HTTPS endpoint for a short-lived username/credential, and
 * coturn validates the HMAC of the same shared secret. That means the ICE list
 * cannot be a constant: it depends on a network round trip.
 *
 * So the list is resolved through here, cached for the lifetime the endpoint
 * declares, and refreshed a little early so a running session never crosses the
 * expiry boundary mid-game.
 *
 * Nothing about this is required. With no credential URL set (the default, and
 * the behaviour of every existing caller) `getIceServers()` returns the static
 * STUN list synchronously-resolved and nothing changes. If the endpoint is
 * slow, down, or returns junk, the STUN list is used and a warning is logged —
 * a broken credential service must never take multiplayer down, it must only
 * lose the relay fallback.
 */

const DEFAULT_TTL_SECONDS = 3600;
// Generous on purpose: this fetch often happens while the page is still
// initialising (bundle parse, first frames), and an abort here costs the relay.
const FETCH_TIMEOUT_MS = 10000;
// Short, so a transient failure (an aborted request during page load, a blip)
// does not lock a session out of the relay for a whole minute.
const FAILURE_BACKOFF_MS = 10 * 1000;
const MIN_CACHE_MS = 5 * 60 * 1000;

let credentialUrl = (typeof TURN_CREDENTIALS_URL === "string" && TURN_CREDENTIALS_URL.trim().length > 0)
    ? TURN_CREDENTIALS_URL.trim()
    : null;
let cache = null;          // the resolved ICE server array
let cacheExpiresAt = 0;    // epoch ms
let inFlight = null;

/**
 * Point the library at a TURN credential endpoint.
 *
 * Defaults to CONFIG.TURN_CREDENTIALS_URL, so no app has to opt in. Pass a
 * falsy value to disable the relay and use the static STUN list only.
 *
 * @param {string|null} url  Full endpoint URL. Any `?id=`/`&id=` attribution is
 *                           the caller's business — this only fetches it.
 */
export function setTurnCredentialUrl(url) {
    credentialUrl = (typeof url === "string" && url.trim().length > 0) ? url.trim() : null;

    // Drop anything cached from a previous endpoint.
    cache = null;
    cacheExpiresAt = 0;
    inFlight = null;
}

export function getTurnCredentialUrl() {
    return credentialUrl;
}

/**
 * The ICE server list to hand to `new RTCPeerConnection({ iceServers })`.
 * Never rejects: falls back to the static STUN list.
 *
 * @returns {Promise<Array>}
 */
export function getIceServers() {
    if(!credentialUrl) {
        return Promise.resolve(USE_ICE_SERVERS);
    }

    const now = Date.now();

    if(cache && now < cacheExpiresAt) {
        return Promise.resolve(cache);
    }

    if(inFlight) {
        return inFlight;
    }

    inFlight = fetchCredentials(credentialUrl)
        .then(function(result) {
            cache = result.iceServers;

            const ttlSeconds = result.ttl > 0 ? result.ttl : DEFAULT_TTL_SECONDS;
            const ttlMs = Math.max(MIN_CACHE_MS, (ttlSeconds - 600) * 1000);

            cacheExpiresAt = Date.now() + ttlMs;
            inFlight = null;

            return cache;
        })
        .catch(function(ex) {
            console.warn("unifiedmphelper: TURN credentials unavailable, using STUN only:", ex && ex.message);

            // Cache the fallback briefly so a hard-down endpoint is not retried
            // on every single peer connection, but recovers within a minute.
            cache = USE_ICE_SERVERS;
            cacheExpiresAt = Date.now() + FAILURE_BACKOFF_MS;
            inFlight = null;

            return cache;
        });

    return inFlight;
}

/**
 * Warm the credential cache ahead of the first peer connection.
 *
 * Credentials have a long TTL, so fetching once when the app starts is free —
 * and it avoids the race this library shipped into: the first join could happen
 * during page initialisation, where a slow request was aborted and the session
 * fell back to STUN-only (no relay, so no connection on networks that need it).
 *
 * Never rejects: it is a warm-up, not a gate.
 *
 * @returns {Promise<Array>}
 */
export function warmIceServers() {
    return getIceServers().catch(function() {
        return USE_ICE_SERVERS;
    });
}

function fetchCredentials(url) {
    if(typeof fetch !== "function") {
        return Promise.reject(new Error("fetch unavailable"));
    }

    const controller = (typeof AbortController !== "undefined") ? new AbortController() : null;
    const timer = controller ? setTimeout(function() { controller.abort(); }, FETCH_TIMEOUT_MS) : null;

    return fetch(url, controller ? { signal: controller.signal } : undefined)
        .then(function(res) {
            if(!res || !res.ok) {
                throw new Error("HTTP " + (res ? res.status : "?"));
            }
            return res.json();
        })
        .then(function(data) {
            if(!data || !Array.isArray(data.iceServers) || data.iceServers.length === 0) {
                throw new Error("no iceServers in response");
            }

            const servers = data.iceServers.filter(isUsableServer);

            if(servers.length === 0) {
                throw new Error("no usable iceServers in response");
            }

            return {
                iceServers: servers,
                ttl: Number(data.ttl) > 0 ? Number(data.ttl) : DEFAULT_TTL_SECONDS
            };
        })
        .finally(function() {
            if(timer) {
                clearTimeout(timer);
            }
        });
}

function isUsableServer(entry) {
    if(!entry) {
        return false;
    }

    if(Array.isArray(entry.urls)) {
        return entry.urls.length > 0;
    }

    return typeof entry.urls === "string" && entry.urls.trim().length > 0;
}

export default {
    setTurnCredentialUrl,
    getTurnCredentialUrl,
    getIceServers,
    warmIceServers
};

export const CONFIG = {
    SECOND: 1000,
    MINUTE: 60000,
    USE_ICE_SERVERS: [
        {urls: "stun:stun.l.google.com:19302"},
        {urls: "stun:stun.stunprotocol.org:3478"},
        {urls: "stun:stun1.l.google.com:19302"},
        {urls: "stun:stun2.l.google.com:19302"},
        {urls: "stun:stun3.l.google.com:19302"},
        {urls: "stun:stun4.l.google.com:19302"}
    ],
    /*
     * TURN credentials are ON BY DEFAULT for Ape Apps games: direct peer
     * connections work most of the time, but when they cannot (symmetric NAT,
     * mDNS-masked host candidates, restrictive firewalls, some OS pairs) a
     * relay is the only way a session happens at all. This endpoint mints
     * short-lived credentials, so nothing secret ships in a client bundle.
     *
     * Apps may override or disable it with setTurnCredentialUrl(); if the
     * endpoint is unreachable the library falls back to USE_ICE_SERVERS above,
     * so this can never make multiplayer worse than it was.
     */
    TURN_CREDENTIALS_URL: "https://turn.apewebapps.com/turn-creds.php",
    MESSAGE_TYPES: {
        STRING: 0,
        OBJECT: 1,
        ARRAY_BUFFER: 2
    },
    QUEUE_THRESH: 2024,
    DEF_PING_INTERVAL: 5000,
    RTC_CHUNK_SIZE: 16000,
    SIO_EVENT: "ump"
};
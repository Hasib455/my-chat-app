const { createHmac, randomUUID } = require('crypto');

const DEFAULT_STUN_SERVERS = Object.freeze([
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' }
]);

function buildRtcIceServers({ turnUrls = '', sharedSecret = '', now = Date.now(), ttlSeconds = 600 } = {}) {
    const iceServers = DEFAULT_STUN_SERVERS.map(server => ({ ...server }));
    if (typeof turnUrls !== 'string' || !turnUrls.trim() ||
        typeof sharedSecret !== 'string' || !sharedSecret) return iceServers;

    const urls = [...new Set(turnUrls.split(',').map(value => value.trim()).filter(Boolean))];
    const validUrls = urls.filter(url => /^turns?:[^\s]+$/i.test(url));
    if (!validUrls.length) return iceServers;

    const expiry = Math.floor(now / 1000) + Math.max(60, Math.min(3600, ttlSeconds));
    const username = `${expiry}:${randomUUID()}`;
    const credential = createHmac('sha1', sharedSecret).update(username).digest('base64');
    iceServers.push({ urls: validUrls, username, credential });
    return iceServers;
}

module.exports = { DEFAULT_STUN_SERVERS, buildRtcIceServers };

const { isSafeImageBuffer } = require('./image-dimensions');

const MAX_IMAGE_DATA_URL_LENGTH = 11_000_000;
const MAX_AUDIO_DATA_URL_LENGTH = 8_000_000;

function normalizeMatchProfile(data) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
    const rawName = typeof data.name === 'string' ? data.name.slice(0, 128) : '';
    const name = rawName.trim().replace(/\s+/g, ' ').slice(0, 32) || 'Stranger';
    const interests = typeof data.interests === 'string'
        ? [...new Set(data.interests.slice(0, 500).toLowerCase().split(',')
            .map((item) => item.trim().replace(/\s+/g, ' ').slice(0, 32))
            .filter(Boolean))].slice(0, 12)
        : [];
    return { name, interests };
}

function isSafeImageDataUrl(value) {
    if (typeof value !== 'string' || value.length > MAX_IMAGE_DATA_URL_LENGTH) return false;
    const match = value.match(/^data:image\/(?:png|jpeg|gif|webp);base64,([A-Za-z0-9+/]+={0,2})$/i);
    return Boolean(match && isSafeImageBuffer(Buffer.from(match[1], 'base64')));
}

function isSafeAudioDataUrl(value) {
    return typeof value === 'string' &&
        value.length <= MAX_AUDIO_DATA_URL_LENGTH &&
        /^data:audio\/(?:ogg|webm|mpeg|wav|mp4)(?:;codecs=[a-z0-9._-]+)?;base64,[A-Za-z0-9+/]+={0,2}$/i.test(value);
}

function hasOnlyKeys(value, allowedKeys) {
    return Object.keys(value).every((key) => allowedKeys.includes(key));
}

function isSafeRtcSignal(data) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
    // Reject extra fields so a valid small candidate cannot carry a huge forwarded payload.
    const description = data.sdp;
    if (description && typeof description === 'object' && !Array.isArray(description)) {
        return hasOnlyKeys(data, ['sdp']) &&
            hasOnlyKeys(description, ['type', 'sdp']) &&
            (description.type === 'offer' || description.type === 'answer') &&
            typeof description.sdp === 'string' &&
            description.sdp.length > 0 &&
            description.sdp.length <= 20_000;
    }
    // Also accept the equivalent flat shape for compatible clients.
    if (typeof description === 'string') {
        return hasOnlyKeys(data, ['type', 'sdp']) &&
            description.length > 0 && description.length <= 20_000 &&
            (data.type === 'offer' || data.type === 'answer');
    }
    const candidate = data.candidate;
    if (!hasOnlyKeys(data, ['candidate']) || !candidate ||
        typeof candidate !== 'object' || Array.isArray(candidate) ||
        !hasOnlyKeys(candidate, ['candidate', 'sdpMid', 'sdpMLineIndex', 'usernameFragment']) ||
        typeof candidate.candidate !== 'string') return false;
    if (candidate.candidate.length > 2_048) return false;
    if (candidate.sdpMid != null && (typeof candidate.sdpMid !== 'string' || candidate.sdpMid.length > 128)) return false;
    if (candidate.usernameFragment != null && (typeof candidate.usernameFragment !== 'string' || candidate.usernameFragment.length > 256)) return false;
    if (candidate.sdpMLineIndex != null && (!Number.isInteger(candidate.sdpMLineIndex) || candidate.sdpMLineIndex < 0 || candidate.sdpMLineIndex > 100)) return false;
    return true;
}

module.exports = { normalizeMatchProfile, isSafeImageDataUrl, isSafeAudioDataUrl, isSafeRtcSignal, MAX_IMAGE_DATA_URL_LENGTH };

const TENOR_MEDIA_HOST = 'media.tenor.com';

function isSafeTenorMediaUrl(value) {
    if (typeof value !== 'string' || value.length > 2048) return false;
    try {
        const url = new URL(value);
        return url.protocol === 'https:' &&
            url.hostname === TENOR_MEDIA_HOST &&
            url.port === '' &&
            url.username === '' &&
            url.password === '' &&
            url.pathname.toLowerCase().endsWith('.gif');
    } catch {
        return false;
    }
}

module.exports = { isSafeTenorMediaUrl };

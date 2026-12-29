const GIPHY_MEDIA_HOST = /^media\d*\.giphy\.com$/i;

function isSafeGiphyMediaUrl(value) {
    if (typeof value !== 'string' || value.length > 2048) return false;
    try {
        const url = new URL(value);
        return url.protocol === 'https:' &&
            GIPHY_MEDIA_HOST.test(url.hostname) &&
            url.port === '' &&
            url.username === '' &&
            url.password === '' &&
            url.pathname.toLowerCase().endsWith('.gif');
    } catch {
        return false;
    }
}

module.exports = { isSafeGiphyMediaUrl };

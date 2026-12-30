'use strict';

const MAX_IMAGE_BYTES = 5_500_000;
const ALLOWED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);
const ALLOWED_HOSTS = new Set([
    'preview.redd.it',
    'i.redd.it',
    'i.imgur.com',
    'images.unsplash.com',
    'images.pexels.com'
]);

function isAllowedImageImportUrl(value) {
    if (typeof value !== 'string' || value.length > 2048) return false;
    try {
        const url = new URL(value);
        const hostAllowed = ALLOWED_HOSTS.has(url.hostname.toLowerCase()) ||
            /^media\\d*\\.giphy\\.com$/i.test(url.hostname);
        return url.protocol === 'https:' && hostAllowed && !url.username && !url.password &&
            !url.port && /\\.(?:png|jpe?g|gif|webp)$/i.test(url.pathname);
    } catch {
        return false;
    }
}

async function fetchAllowedImageImport(value, fetchImpl = fetch) {
    if (!isAllowedImageImportUrl(value)) {
        const error = new Error('Unsupported image URL.');
        error.code = 'UNSUPPORTED_IMAGE';
        throw error;
    }
    const response = await fetchImpl(value, {
        method: 'GET',
        redirect: 'error',
        headers: { Accept: 'image/png,image/jpeg,image/gif,image/webp' },
        signal: AbortSignal.timeout(8000)
    });
    if (!response.ok) throw new Error('Image host returned ' + response.status);
    const contentType = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!ALLOWED_IMAGE_TYPES.has(contentType)) {
        const error = new Error('Unsupported image content type.');
        error.code = 'UNSUPPORTED_IMAGE';
        throw error;
    }
    const declaredLength = Number(response.headers.get('content-length') || 0);
    if (declaredLength > MAX_IMAGE_BYTES) {
        const error = new Error('Image is too large.');
        error.code = 'IMAGE_TOO_LARGE';
        throw error;
    }
    const chunks = [];
    let total = 0;
    for await (const chunk of response.body) {
        const buffer = Buffer.from(chunk);
        total += buffer.length;
        if (total > MAX_IMAGE_BYTES) {
            await response.body.cancel().catch(() => {});
            const error = new Error('Image is too large.');
            error.code = 'IMAGE_TOO_LARGE';
            throw error;
        }
        chunks.push(buffer);
    }
    if (!total) {
        const error = new Error('Empty image response.');
        error.code = 'UNSUPPORTED_IMAGE';
        throw error;
    }
    return { body: Buffer.concat(chunks, total), contentType };
}

module.exports = { fetchAllowedImageImport, isAllowedImageImportUrl, MAX_IMAGE_BYTES };

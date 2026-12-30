'use strict';

const { isSafeImageBuffer } = require('./image-dimensions');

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
            /^media\d*\.giphy\.com$/i.test(url.hostname);
        return url.protocol === 'https:' && hostAllowed && !url.username && !url.password &&
            !url.port && /\.(?:png|jpe?g|gif|webp)$/i.test(url.pathname);
    } catch {
        return false;
    }
}

function matchesImageSignature(buffer, contentType) {
    if (!Buffer.isBuffer(buffer)) return false;
    switch (contentType) {
        case 'image/png':
            return buffer.length >= 8 && buffer.subarray(0, 8).equals(
                Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
            );
        case 'image/jpeg':
            return buffer.length >= 3 && buffer[0] === 0xff &&
                buffer[1] === 0xd8 && buffer[2] === 0xff;
        case 'image/gif':
            return buffer.length >= 6 &&
                (buffer.toString('ascii', 0, 6) === 'GIF87a' ||
                    buffer.toString('ascii', 0, 6) === 'GIF89a');
        case 'image/webp':
            return buffer.length >= 12 &&
                buffer.toString('ascii', 0, 4) === 'RIFF' &&
                buffer.toString('ascii', 8, 12) === 'WEBP';
        default:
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
    const body = Buffer.concat(chunks, total);
    if (!matchesImageSignature(body, contentType) || !isSafeImageBuffer(body)) {
        const error = new Error('Image bytes or dimensions are not supported.');
        error.code = 'UNSUPPORTED_IMAGE';
        throw error;
    }
    return { body, contentType };
}

module.exports = { fetchAllowedImageImport, isAllowedImageImportUrl, MAX_IMAGE_BYTES };

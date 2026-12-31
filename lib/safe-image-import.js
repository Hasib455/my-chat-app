'use strict';

const dns = require('node:dns').promises;
const https = require('node:https');
const { isPublicIpAddress } = require('./public-ip');
const { isSafeImageBuffer } = require('./image-dimensions');

const MAX_IMAGE_BYTES = 8_000_000;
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

function imageImportError(message, code) {
    const error = new Error(message);
    error.code = code;
    return error;
}

async function resolvePublicImageHost(hostname, lookupImpl = dns.lookup, timeoutMs = 8000) {
    let records;
    let timeout;
    try {
        records = await Promise.race([
            lookupImpl(hostname, { all: true, verbatim: true }),
            new Promise((_, reject) => {
                timeout = setTimeout(() => reject(
                    imageImportError('Image host lookup timed out.', 'IMAGE_DNS_TIMEOUT')
                ), timeoutMs);
            })
        ]);
    } catch (error) {
        if (error.code === 'IMAGE_DNS_TIMEOUT') throw error;
        throw imageImportError('Image host could not be resolved.', 'IMAGE_DNS_FAILED');
    } finally {
        clearTimeout(timeout);
    }
    if (!Array.isArray(records) || records.length === 0 ||
        records.some((record) => !record || !isPublicIpAddress(record.address))) {
        throw imageImportError('Image host resolved to a non-public address.', 'UNSAFE_IMAGE_HOST');
    }
    return records[0];
}

function requestImageFromPinnedAddress(url, address, requestImpl = https.request, timeoutMs = 8000) {
    return new Promise((resolve, reject) => {
        let settled = false;
        let requestTimer;
        const fail = (error) => {
            if (settled) return;
            settled = true;
            clearTimeout(requestTimer);
            reject(error);
        };
        const options = {
            method: 'GET',
            headers: { Accept: 'image/png,image/jpeg,image/gif,image/webp' },
            servername: url.hostname,
            lookup: (hostname, lookupOptions, callback) => {
                if (hostname.toLowerCase() !== url.hostname.toLowerCase()) {
                    const error = new Error('Unexpected image host lookup.');
                    error.code = 'UNSAFE_IMAGE_HOST';
                    callback(error);
                    return;
                }
                if (lookupOptions?.all) {
                    callback(null, [{ address: address.address, family: address.family }]);
                } else {
                    callback(null, address.address, address.family);
                }
            }
        };

        const request = requestImpl(url, options, (response) => {
            const status = response.statusCode || 0;
            if (status < 200 || status >= 300) {
                response.resume?.();
                fail(imageImportError(
                    status >= 300 && status < 400 ? 'Image redirects are not supported.' : 'Image host returned ' + status,
                    status >= 300 && status < 400 ? 'IMAGE_REDIRECT' : 'IMAGE_UPSTREAM_ERROR'
                ));
                return;
            }

            const contentType = String(response.headers?.['content-type'] || '')
                .split(';')[0].trim().toLowerCase();
            if (!ALLOWED_IMAGE_TYPES.has(contentType)) {
                response.resume?.();
                fail(imageImportError('Unsupported image content type.', 'UNSUPPORTED_IMAGE'));
                return;
            }
            const declaredLength = Number(response.headers?.['content-length'] || 0);
            if (declaredLength > MAX_IMAGE_BYTES) {
                response.resume?.();
                fail(imageImportError('Image is too large.', 'IMAGE_TOO_LARGE'));
                return;
            }

            const chunks = [];
            let total = 0;
            response.on('data', (chunk) => {
                if (settled) return;
                const buffer = Buffer.from(chunk);
                total += buffer.length;
                if (total > MAX_IMAGE_BYTES) {
                    const error = imageImportError('Image is too large.', 'IMAGE_TOO_LARGE');
                    fail(error);
                    request.destroy(error);
                    return;
                }
                chunks.push(buffer);
            });
            response.on('end', () => {
                if (settled) return;
                if (!total) {
                    fail(imageImportError('Empty image response.', 'UNSUPPORTED_IMAGE'));
                    return;
                }
                const body = Buffer.concat(chunks, total);
                if (!matchesImageSignature(body, contentType) || !isSafeImageBuffer(body)) {
                    fail(imageImportError('Image bytes or dimensions are not supported.', 'UNSUPPORTED_IMAGE'));
                    return;
                }
                settled = true;
                clearTimeout(requestTimer);
                resolve({ body, contentType });
            });
            response.on('error', fail);
        });

        request.on('error', fail);
        const timeoutError = imageImportError('Image request timed out.', 'IMAGE_TIMEOUT');
        requestTimer = setTimeout(() => request.destroy(timeoutError), timeoutMs);
        request.setTimeout?.(timeoutMs, () => request.destroy(timeoutError));
        request.end();
    });
}

async function fetchAllowedImageImport(value, {
    lookupImpl = dns.lookup,
    requestImpl = https.request,
    timeoutMs = 8000
} = {}) {
    if (!isAllowedImageImportUrl(value)) {
        throw imageImportError('Unsupported image URL.', 'UNSUPPORTED_IMAGE');
    }
    if (!Number.isFinite(timeoutMs) || timeoutMs < 1) {
        throw new TypeError('A positive image import timeout is required.');
    }
    const url = new URL(value);
    // DNS resolution and response streaming share one absolute request budget.
    const deadline = Date.now() + timeoutMs;
    const address = await resolvePublicImageHost(url.hostname, lookupImpl, timeoutMs);
    const remainingMs = Math.max(1, deadline - Date.now());
    return requestImageFromPinnedAddress(url, address, requestImpl, remainingMs);
}

module.exports = {
    fetchAllowedImageImport,
    isAllowedImageImportUrl,
    resolvePublicImageHost,
    MAX_IMAGE_BYTES
};

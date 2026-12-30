const test = require('node:test');
const assert = require('node:assert/strict');
const { fetchAllowedImageImport, isAllowedImageImportUrl, MAX_IMAGE_BYTES } = require('../lib/safe-image-import');

test('image URL import only permits HTTPS URLs from approved image hosts', () => {
    assert.equal(isAllowedImageImportUrl('https://preview.redd.it/photo.jpg?width=715&format=pjpg'), true);
    assert.equal(isAllowedImageImportUrl('https://i.redd.it/photo.webp'), true);
    assert.equal(isAllowedImageImportUrl('https://media0.giphy.com/media/id/giphy.gif'), true);
    assert.equal(isAllowedImageImportUrl('http://preview.redd.it/photo.jpg'), false);
    assert.equal(isAllowedImageImportUrl('https://preview.redd.it.evil.example/photo.jpg'), false);
    assert.equal(isAllowedImageImportUrl('https://example.com/photo.jpg'), false);
    assert.equal(isAllowedImageImportUrl('https://preview.redd.it/photo.svg'), false);
    assert.equal(isAllowedImageImportUrl('https://user:pass@preview.redd.it/photo.jpg'), false);
    assert.equal(isAllowedImageImportUrl('https://preview.redd.it:8443/photo.jpg'), false);
    assert.equal(isAllowedImageImportUrl('x'.repeat(2049)), false);
});

test('image import verifies file signatures for every supported image format', async () => {
    const fixtures = [
        ['image/png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
        ['image/jpeg', Buffer.from([0xff, 0xd8, 0xff, 0xd9])],
        ['image/gif', Buffer.from('GIF89a')],
        ['image/webp', Buffer.from('RIFF0000WEBP')]
    ];
    for (const [contentType, payload] of fixtures) {
        const extension = contentType.split('/')[1];
        const fetchImpl = async () => new Response(payload, {
            status: 200,
            headers: { 'content-type': contentType, 'content-length': String(payload.length) }
        });
        const result = await fetchAllowedImageImport('https://preview.redd.it/photo.' + extension, fetchImpl);
        assert.equal(result.contentType, contentType);
        assert.deepEqual(result.body, payload);
    }
});

test('image import rejects bytes that do not match the declared image MIME type', async () => {
    await assert.rejects(
        fetchAllowedImageImport('https://preview.redd.it/photo.jpg', async () => new Response('not really a jpeg', {
            headers: { 'content-type': 'image/jpeg' }
        })),
        (error) => error.code === 'UNSUPPORTED_IMAGE'
    );
    await assert.rejects(
        fetchAllowedImageImport('https://preview.redd.it/photo.webp', async () => new Response(Buffer.from('RIFF0000WAVE'), {
            headers: { 'content-type': 'image/webp' }
        })),
        (error) => error.code === 'UNSUPPORTED_IMAGE'
    );
});

test('image import rejects unsupported MIME types and oversized payloads', async () => {
    await assert.rejects(
        fetchAllowedImageImport('https://preview.redd.it/photo.jpg', async () => new Response('not image', {
            headers: { 'content-type': 'text/html' }
        })),
        (error) => error.code === 'UNSUPPORTED_IMAGE'
    );
    await assert.rejects(
        fetchAllowedImageImport('https://preview.redd.it/photo.jpg', async () => new Response('large', {
            headers: { 'content-type': 'image/jpeg', 'content-length': String(MAX_IMAGE_BYTES + 1) }
        })),
        (error) => error.code === 'IMAGE_TOO_LARGE'
    );
});


test('image import enforces its byte limit while streaming and disables redirects', async () => {
    const firstChunk = Buffer.alloc(3_000_000);
    firstChunk[0] = 0xff;
    firstChunk[1] = 0xd8;
    firstChunk[2] = 0xff;
    const secondChunk = Buffer.alloc(MAX_IMAGE_BYTES - firstChunk.length + 1);
    const stream = new ReadableStream({
        start(controller) {
            controller.enqueue(firstChunk);
            controller.enqueue(secondChunk);
            controller.close();
        }
    });
    let requestOptions;
    await assert.rejects(
        fetchAllowedImageImport('https://preview.redd.it/photo.jpg', async (_url, options) => {
            requestOptions = options;
            return new Response(stream, { headers: { 'content-type': 'image/jpeg' } });
        }),
        (error) => error.code === 'IMAGE_TOO_LARGE'
    );
    assert.equal(requestOptions.method, 'GET');
    assert.equal(requestOptions.redirect, 'error');
});

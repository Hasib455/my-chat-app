const test = require('node:test');
const assert = require('node:assert/strict');
const { fetchAllowedImageImport, isAllowedImageImportUrl, MAX_IMAGE_BYTES } = require('../lib/safe-image-import');

test('image URL import only permits HTTPS URLs from approved image hosts', () => {
    assert.equal(MAX_IMAGE_BYTES, 8_000_000);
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
    const png = Buffer.alloc(24);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(png);
    png.writeUInt32BE(13, 8); png.write('IHDR', 12, 'ascii');
    png.writeUInt32BE(1, 16); png.writeUInt32BE(1, 20);
    const jpeg = Buffer.from([0xff,0xd8,0xff,0xc0,0x00,0x11,0x08,0x00,0x01,0x00,0x01,0x03,0x01,0x11,0x00,0x02,0x11,0x00,0x03,0x11,0x00,0xff,0xd9]);
    const gif = Buffer.concat([Buffer.from('GIF89a'), Buffer.from([1,0,1,0])]);
    const webp = Buffer.alloc(30);
    webp.write('RIFF',0); webp.writeUInt32LE(22,4); webp.write('WEBP',8);
    webp.write('VP8X',12); webp.writeUInt32LE(10,16);
    webp.writeUIntLE(0,24,3); webp.writeUIntLE(0,27,3);
    const fixtures = [['image/png',png],['image/jpeg',jpeg],['image/gif',gif],['image/webp',webp]];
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

test('image import rejects excessive pixel dimensions even when compressed bytes are small', async () => {
    const png = Buffer.alloc(24);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(png);
    png.writeUInt32BE(13, 8); png.write('IHDR', 12, 'ascii');
    png.writeUInt32BE(8000, 16); png.writeUInt32BE(8000, 20);
    await assert.rejects(
        fetchAllowedImageImport('https://preview.redd.it/large.png', async () => new Response(png, {
            headers: { 'content-type': 'image/png' }
        })),
        (error) => error.code === 'UNSUPPORTED_IMAGE'
    );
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

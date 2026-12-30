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

test('image import checks response MIME type and returns bounded image bytes', async () => {
    const payload = Buffer.from([1, 2, 3, 4]);
    const fetchImpl = async () => new Response(payload, {
        status: 200,
        headers: { 'content-type': 'image/jpeg', 'content-length': String(payload.length) }
    });
    const result = await fetchAllowedImageImport('https://preview.redd.it/photo.jpg', fetchImpl);
    assert.equal(result.contentType, 'image/jpeg');
    assert.deepEqual(result.body, payload);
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

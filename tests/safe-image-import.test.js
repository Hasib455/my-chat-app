const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const {
    fetchAllowedImageImport, isAllowedImageImportUrl, resolvePublicImageHost, MAX_IMAGE_BYTES
} = require('../lib/safe-image-import');
const { isPublicIpAddress } = require('../lib/public-ip');

function gifFixture(width = 1, height = 1, frameCount = 1) {
    const header = Buffer.alloc(13);
    header.write('GIF89a', 0, 'ascii');
    header.writeUInt16LE(width, 6);
    header.writeUInt16LE(height, 8);
    const frames = [];
    for (let index = 0; index < frameCount; index += 1) {
        const descriptor = Buffer.alloc(10);
        descriptor[0] = 0x2c;
        descriptor.writeUInt16LE(width, 5);
        descriptor.writeUInt16LE(height, 7);
        descriptor[9] = 0x02;
        frames.push(descriptor, Buffer.from([0x02, 0x02, 0x44, 0x01, 0x00]));
    }
    return Buffer.concat([header, ...frames, Buffer.from([0x3b])]);
}

function pngFixture(width = 1, height = 1) {
    const png = Buffer.alloc(24);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(png);
    png.writeUInt32BE(13, 8); png.write('IHDR', 12, 'ascii');
    png.writeUInt32BE(width, 16); png.writeUInt32BE(height, 20);
    return png;
}

function mockRequestFactory({ statusCode = 200, headers = {}, chunks = [] } = {}) {
    let capturedOptions;
    const requestImpl = (_url, options, callback) => {
        capturedOptions = options;
        const request = new EventEmitter();
        request.setTimeout = () => request;
        request.destroy = (error) => { if (error) process.nextTick(() => request.emit('error', error)); };
        request.end = () => {
            const response = new EventEmitter();
            response.statusCode = statusCode;
            response.headers = headers;
            response.resume = () => {};
            process.nextTick(() => {
                callback(response);
                for (const chunk of chunks) response.emit('data', chunk);
                response.emit('end');
            });
        };
        return request;
    };
    return { requestImpl, getOptions: () => capturedOptions };
}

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

test('public IP validation rejects loopback, private, link-local, and reserved ranges', () => {
    for (const address of ['127.0.0.1', '10.0.0.1', '172.16.0.1', '192.168.1.1',
        '169.254.169.254', '100.64.0.1', '224.0.0.1', '::1', 'fc00::1',
        'fe80::1', '::ffff:127.0.0.1', '64:ff9b::808:808', '2001:db8::1']) {
        assert.equal(isPublicIpAddress(address), false, address);
    }
    for (const address of ['1.1.1.1', '8.8.8.8', '2606:4700:4700::1111']) {
        assert.equal(isPublicIpAddress(address), true, address);
    }
    assert.equal(isPublicIpAddress('not-an-ip'), false);
});

test('DNS resolution fails closed if any answer is non-public', async () => {
    await assert.rejects(
        resolvePublicImageHost('preview.redd.it', async () => [
            { address: '93.184.216.34', family: 4 },
            { address: '127.0.0.1', family: 4 }
        ]),
        (error) => error.code === 'UNSAFE_IMAGE_HOST'
    );
    await assert.rejects(
        resolvePublicImageHost('preview.redd.it', async () => { throw new Error('DNS unavailable'); }),
        (error) => error.code === 'IMAGE_DNS_FAILED'
    );
});

test('image import pins HTTPS lookup to the validated public DNS answer', async () => {
    const png = pngFixture();
    const mock = mockRequestFactory({
        headers: { 'content-type': 'image/png', 'content-length': String(png.length) },
        chunks: [png]
    });
    let dnsOptions;
    const result = await fetchAllowedImageImport('https://preview.redd.it/photo.png', {
        lookupImpl: async (_hostname, options) => {
            dnsOptions = options;
            return [{ address: '93.184.216.34', family: 4 }];
        },
        requestImpl: mock.requestImpl
    });
    assert.equal(result.contentType, 'image/png');
    assert.deepEqual(result.body, png);
    assert.deepEqual(dnsOptions, { all: true, verbatim: true });
    const options = mock.getOptions();
    assert.equal(options.servername, 'preview.redd.it');
    let pinned;
    options.lookup('preview.redd.it', {}, (error, address, family) => {
        assert.ifError(error);
        pinned = { address, family };
    });
    assert.deepEqual(pinned, { address: '93.184.216.34', family: 4 });
    options.lookup('attacker.example', {}, (error) => {
        assert.equal(error.code, 'UNSAFE_IMAGE_HOST');
    });
});

test('image import verifies image signatures and decoded dimensions', async () => {
    const png = pngFixture();
    const mock = mockRequestFactory({
        headers: { 'content-type': 'image/png' },
        chunks: [png]
    });
    const result = await fetchAllowedImageImport('https://preview.redd.it/photo.png', {
        lookupImpl: async () => [{ address: '93.184.216.34', family: 4 }],
        requestImpl: mock.requestImpl
    });
    assert.deepEqual(result.body, png);

    const oversized = pngFixture(8000, 8000);
    const oversizedMock = mockRequestFactory({
        headers: { 'content-type': 'image/png' },
        chunks: [oversized]
    });
    await assert.rejects(
        fetchAllowedImageImport('https://preview.redd.it/large.png', {
            lookupImpl: async () => [{ address: '93.184.216.34', family: 4 }],
            requestImpl: oversizedMock.requestImpl
        }),
        (error) => error.code === 'UNSUPPORTED_IMAGE'
    );
});

test('image import enforces byte limits while streaming and rejects redirects', async () => {
    const firstChunk = Buffer.alloc(3_000_000);
    const secondChunk = Buffer.alloc(MAX_IMAGE_BYTES - firstChunk.length + 1);
    const mock = mockRequestFactory({
        headers: { 'content-type': 'image/jpeg' },
        chunks: [firstChunk, secondChunk]
    });
    await assert.rejects(
        fetchAllowedImageImport('https://preview.redd.it/photo.jpg', {
            lookupImpl: async () => [{ address: '93.184.216.34', family: 4 }],
            requestImpl: mock.requestImpl
        }),
        (error) => error.code === 'IMAGE_TOO_LARGE'
    );

    const redirectMock = mockRequestFactory({ statusCode: 302, headers: { location: 'https://127.0.0.1/x' } });
    await assert.rejects(
        fetchAllowedImageImport('https://preview.redd.it/photo.jpg', {
            lookupImpl: async () => [{ address: '93.184.216.34', family: 4 }],
            requestImpl: redirectMock.requestImpl
        }),
        (error) => error.code === 'IMAGE_REDIRECT'
    );
});

test('image import bounds DNS resolution and the complete HTTPS request duration', async () => {
    await assert.rejects(
        resolvePublicHostThatNeverCompletes(),
        (error) => error.code === 'IMAGE_DNS_TIMEOUT'
    );

    const requestImpl = () => {
        const request = new EventEmitter();
        request.setTimeout = () => request;
        request.end = () => {};
        request.destroy = (error) => process.nextTick(() => request.emit('error', error));
        return request;
    };
    await assert.rejects(
        fetchAllowedImageImport('https://preview.redd.it/photo.png', {
            lookupImpl: async () => [{ address: '93.184.216.34', family: 4 }],
            requestImpl,
            timeoutMs: 5
        }),
        (error) => error.code === 'IMAGE_TIMEOUT'
    );
});

async function resolvePublicHostThatNeverCompletes() {
    return resolvePublicImageHost('preview.redd.it', () => new Promise(() => {}), 5);
}

test('image import rejects unsupported MIME types and mismatched signatures', async () => {
    const html = Buffer.from('<html>no</html>');
    const mock = mockRequestFactory({ headers: { 'content-type': 'text/html' }, chunks: [html] });
    await assert.rejects(
        fetchAllowedImageImport('https://preview.redd.it/photo.jpg', {
            lookupImpl: async () => [{ address: '93.184.216.34', family: 4 }],
            requestImpl: mock.requestImpl
        }),
        (error) => error.code === 'UNSUPPORTED_IMAGE'
    );
});

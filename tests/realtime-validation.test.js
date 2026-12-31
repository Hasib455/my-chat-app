const test = require('node:test');
const assert = require('node:assert/strict');
const { isSafeImageBuffer, MAX_ANIMATION_FRAMES } = require('../lib/image-dimensions');
const {
    normalizeMatchProfile,
    isSafeImageDataUrl,
    isSafeAudioDataUrl,
    isSafeRtcSignal,
    MAX_IMAGE_DATA_URL_LENGTH
} = require('../lib/realtime-validation');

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

function animatedWebpFixture(width = 1, height = 1, frameCount = 1) {
    const chunk = (name, payload) => {
        const header = Buffer.alloc(8);
        header.write(name, 0, 'ascii');
        header.writeUInt32LE(payload.length, 4);
        return Buffer.concat([header, payload, ...(payload.length % 2 ? [Buffer.from([0])] : [])]);
    };
    const extended = Buffer.alloc(10);
    extended[0] = 0x02;
    extended.writeUIntLE(width - 1, 4, 3);
    extended.writeUIntLE(height - 1, 7, 3);
    const animation = Buffer.alloc(6);
    const frames = Array.from({ length: frameCount }, () => {
        const frame = Buffer.alloc(16);
        frame.writeUIntLE(width - 1, 6, 3);
        frame.writeUIntLE(height - 1, 9, 3);
        return chunk('ANMF', frame);
    });
    const body = Buffer.concat([
        Buffer.from('WEBP', 'ascii'),
        chunk('VP8X', extended),
        chunk('ANIM', animation),
        ...frames
    ]);
    const riff = Buffer.alloc(8);
    riff.write('RIFF', 0, 'ascii');
    riff.writeUInt32LE(body.length, 4);
    return Buffer.concat([riff, body]);
}

const pngFixture = (width = 1, height = 1) => {
    const buffer = Buffer.alloc(24);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buffer);
    buffer.writeUInt32BE(13, 8);
    buffer.write('IHDR', 12, 'ascii');
    buffer.writeUInt32BE(width, 16);
    buffer.writeUInt32BE(height, 20);
    return 'data:image/png;base64,' + buffer.toString('base64');
};



test('animated GIF and WebP frame decoding stays within frame and pixel budgets', () => {
    assert.equal(isSafeImageBuffer(gifFixture(1, 1, MAX_ANIMATION_FRAMES)), true);
    assert.equal(isSafeImageBuffer(gifFixture(1, 1, MAX_ANIMATION_FRAMES + 1)), false);
    assert.equal(isSafeImageBuffer(gifFixture(6000, 5000, 3)), false);

    assert.equal(isSafeImageBuffer(animatedWebpFixture(1, 1, MAX_ANIMATION_FRAMES)), true);
    assert.equal(isSafeImageBuffer(animatedWebpFixture(1, 1, MAX_ANIMATION_FRAMES + 1)), false);
    assert.equal(isSafeImageBuffer(animatedWebpFixture(6000, 5000, 3)), false);
});

test('match profiles are normalized and bounded', () => {
    assert.deepEqual(normalizeMatchProfile({
        name: '  Alex   Example  ',
        interests: 'Music, games, MUSIC, ' + 'x'.repeat(80) + ', books'
    }), {
        name: 'Alex Example',
        interests: ['music', 'games', 'x'.repeat(32), 'books']
    });
    assert.equal(normalizeMatchProfile({ name: '   ' }).name, 'Stranger');
    assert.equal(normalizeMatchProfile(null), null);
    assert.equal(normalizeMatchProfile([]), null);
});

test('image and voice payloads accept only bounded base64 data URLs', () => {
    assert.equal(isSafeImageDataUrl(pngFixture()), true);
    assert.equal(isSafeImageDataUrl('data:image/png;base64,' + 'A'.repeat(MAX_IMAGE_DATA_URL_LENGTH)), false);
    assert.equal(isSafeImageDataUrl(pngFixture(12_001, 1)), false);
    assert.equal(isSafeImageDataUrl(pngFixture(6000, 5000)), true);
    assert.equal(isSafeImageDataUrl(pngFixture(6000, 6000)), false);
    assert.equal(isSafeImageDataUrl(pngFixture(8000, 8000)), false);
    assert.equal(isSafeImageDataUrl('data:image/png;base64,aGVsbG8='), false);
    assert.equal(isSafeImageDataUrl('data:image/svg+xml;base64,PHN2Zz4='), false);
    assert.equal(isSafeImageDataUrl('https://example.com/image.png'), false);
    assert.equal(isSafeAudioDataUrl('data:audio/ogg;codecs=opus;base64,aGVsbG8='), true);
    assert.equal(isSafeAudioDataUrl('data:audio/html;base64,aGVsbG8='), false);
    assert.equal(isSafeAudioDataUrl('data:audio/ogg;base64,not base64!'), false);
});

test('WebRTC signaling accepts bounded SDP and ICE candidates only', () => {
    assert.equal(isSafeRtcSignal({ sdp: { type: 'offer', sdp: 'v=0' } }), true);
    assert.equal(isSafeRtcSignal({ sdp: { type: 'answer', sdp: 'v=0' } }), true);
    assert.equal(isSafeRtcSignal({ sdp: { type: 'pranswer', sdp: 'v=0' } }), false);
    assert.equal(isSafeRtcSignal({ sdp: { type: 'offer', sdp: 'x'.repeat(20_001) } }), false);
    assert.equal(isSafeRtcSignal({ type: 'offer', sdp: 'v=0\\r\\n' }), true);
    assert.equal(isSafeRtcSignal({ type: 'pranswer', sdp: 'v=0' }), false);
    assert.equal(isSafeRtcSignal({ candidate: { candidate: 'candidate:1', sdpMLineIndex: 0 } }), true);
    assert.equal(isSafeRtcSignal({ candidate: { candidate: 'candidate:1', sdpMLineIndex: 0, payload: 'x'.repeat(100_000) } }), false);
    assert.equal(isSafeRtcSignal({ candidate: { candidate: 'candidate:1', sdpMLineIndex: 0 }, payload: 'x'.repeat(100_000) }), false);
    assert.equal(isSafeRtcSignal({ sdp: { type: 'offer', sdp: 'v=0', payload: 'x'.repeat(100_000) } }), false);
    assert.equal(isSafeRtcSignal({ candidate: { candidate: 'x'.repeat(2049) } }), false);
    assert.equal(isSafeRtcSignal({ sdp: 'x'.repeat(20_001), type: 'offer' }), false);
    assert.equal(isSafeRtcSignal('not an object'), false);
});

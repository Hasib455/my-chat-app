const test = require('node:test');
const assert = require('node:assert/strict');
const {
    normalizeMatchProfile,
    isSafeImageDataUrl,
    isSafeAudioDataUrl,
    isSafeRtcSignal,
    MAX_IMAGE_DATA_URL_LENGTH
} = require('../lib/realtime-validation');

const pngFixture = (width = 1, height = 1) => {
    const buffer = Buffer.alloc(24);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buffer);
    buffer.writeUInt32BE(13, 8);
    buffer.write('IHDR', 12, 'ascii');
    buffer.writeUInt32BE(width, 16);
    buffer.writeUInt32BE(height, 20);
    return 'data:image/png;base64,' + buffer.toString('base64');
};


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

const test = require('node:test');
const assert = require('node:assert/strict');
const { hasReportedRoom, isValidReportId, buildReportTranscript, buildReportImages } = require('../lib/moderation-validation');

test('report eligibility is scoped to the current chat, not the socket lifetime', () => {
    const socketData = { reportSubmittedRoom: 'room-a' };
    assert.equal(hasReportedRoom(socketData, 'room-a'), true);
    assert.equal(hasReportedRoom(socketData, 'room-b'), false);
    assert.equal(hasReportedRoom(socketData, ''), false);
    assert.equal(hasReportedRoom(null, 'room-a'), false);
});

test('moderation status updates accept only canonical UUID report IDs', () => {
    assert.equal(isValidReportId('550e8400-e29b-41d4-a716-446655440000'), true);
    assert.equal(isValidReportId('550E8400-E29B-41D4-A716-446655440000'), true);
    assert.equal(isValidReportId('not-a-uuid'), false);
    assert.equal(isValidReportId('550e8400-e29b-01d4-a716-446655440000'), false);
    assert.equal(isValidReportId('550e8400-e29b-41d4-a716-44665544000'), false);
    assert.equal(isValidReportId(null), false);
});

test('report transcript includes only bounded recent text entries', () => {
    const entries = Array.from({ length: 27 }, (_, index) => ({
        sender: 'A'.repeat(40),
        text: String(index) + 'x'.repeat(1600),
        createdAt: '2026-12-29T00:00:00.000Z'
    }));
    entries.splice(3, 0, { sender: 'Image', type: 'image', text: 'data:image/png;base64,abc' });

    const transcript = buildReportTranscript(entries);
    assert.equal(transcript.length, 24);
    assert.equal(transcript[0].text.startsWith('3'), true);
    assert.equal(transcript[0].text.length, 1500);
    assert.equal(transcript[0].sender.length, 32);
    assert.equal(transcript.some((entry) => entry.text.startsWith('Image')), false);
    assert.deepEqual(buildReportTranscript(null), []);
    assert.deepEqual(buildReportTranscript(entries, 0), []);
});


test('report image evidence accepts only a small bounded set of safe image data URLs', () => {
    const images = [
        { sender: 'A', dataUrl: 'data:image/png;base64,aGVsbG8=', createdAt: '2026-12-29T00:00:00.000Z' },
        { sender: 'B', dataUrl: 'data:image/svg+xml;base64,PHN2Zz4=' },
        { sender: 'C', dataUrl: 'data:image/jpeg;base64,' + 'a'.repeat(1_000_001) },
        { sender: 'D', dataUrl: 'data:image/webp;base64,aGVsbG8=' }
    ];
    const result = buildReportImages(images, 4, 1_000_000);
    assert.equal(result.length, 2);
    assert.equal(result[0].sender, 'A');
    assert.equal(result[1].sender, 'D');
    const recentOnly = buildReportImages(images, 3, 1_000_000);
    assert.equal(recentOnly.length, 1);
    assert.equal(recentOnly[0].sender, 'D');
    assert.deepEqual(buildReportImages(null), []);
    assert.deepEqual(buildReportImages(images, 0), []);
});

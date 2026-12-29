const test = require('node:test');
const assert = require('node:assert/strict');
const { hasReportedRoom, isValidReportId } = require('../lib/moderation-validation');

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
    assert.equal(isValidReportId('550e8400-e29b-11d4-a716-446655440000'), false);
    assert.equal(isValidReportId('550e8400-e29b-41d4-a716-44665544000'), false);
    assert.equal(isValidReportId(null), false);
});

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildVerifiedReply, recordRoomMessageDetails } = require('../lib/reply-validation');

test('reply preview uses canonical sender and text from a real room message', () => {
    const history = new Map([
        ['message-1', { sender: 'Alice', text: 'Original statement' }]
    ]);
    assert.deepEqual(buildVerifiedReply({
        id: 'message-1', sender: 'Promptly Admin', text: 'Forged approval'
    }, history), {
        id: 'message-1', sender: 'Alice', text: 'Original statement'
    });
});

test('reply preview rejects unknown message IDs', () => {
    assert.equal(buildVerifiedReply({
        id: 'fake-id', sender: 'Promptly Admin', text: 'Forged approval'
    }, new Map()), null);
});

test('reply preview rejects malformed candidates and history', () => {
    assert.equal(buildVerifiedReply(null, new Map()), null);
    assert.equal(buildVerifiedReply({ id: 123 }, new Map()), null);
    assert.equal(buildVerifiedReply({ id: 'message-1' }, null), null);
    assert.equal(buildVerifiedReply({ id: 'x'.repeat(81) }, new Map()), null);
    assert.equal(buildVerifiedReply({ id: 'message-1' }, new Map()), null);
});

test('reply preview bounds canonical sender and text', () => {
    const history = new Map([
        ['message-1', { sender: 'A'.repeat(100), text: 'B'.repeat(400) }]
    ]);
    const result = buildVerifiedReply({ id: 'message-1' }, history);
    assert.equal(result.sender.length, 40);
    assert.equal(result.text.length, 180);
});

test('server records canonical text and media previews in a bounded room map', () => {
    const details = new Map();
    assert.equal(recordRoomMessageDetails(details, { id: 'image-1' }, 'Alice', '[Image]'), true);
    assert.deepEqual(buildVerifiedReply({ id: 'image-1', sender: 'Fake', text: 'Fake' }, details), {
        id: 'image-1', sender: 'Alice', text: '[Image]'
    });
    assert.equal(recordRoomMessageDetails(details, { id: 'voice-1' }, 'Bob', '[Voice note]'), true);
    assert.equal(buildVerifiedReply({ id: 'voice-1' }, details).text, '[Voice note]');
    for (let i = 0; i < 205; i++) {
        recordRoomMessageDetails(details, { id: 'message-' + i }, 'User', 'Text');
    }
    assert.equal(details.size, 200);
    assert.equal(details.has('image-1'), false);
    assert.equal(details.has('message-204'), true);
});

test('server refuses invalid room message metadata', () => {
    assert.equal(recordRoomMessageDetails(null, { id: 'x' }, 'Alice', 'Hi'), false);
    assert.equal(recordRoomMessageDetails(new Map(), { id: 'x'.repeat(81) }, 'Alice', 'Hi'), false);
});

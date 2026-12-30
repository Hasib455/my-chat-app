'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildVerifiedReply } = require('../lib/reply-validation');

test('reply preview uses canonical sender and text from a real room message', () => {
    const history = new Map([
        ['message-1', { sender: 'Alice', text: 'Original statement' }]
    ]);

    assert.deepEqual(buildVerifiedReply({
        id: 'message-1',
        sender: 'Promptly Admin',
        text: 'Forged approval'
    }, history), {
        id: 'message-1',
        sender: 'Alice',
        text: 'Original statement'
    });
});

test('reply preview rejects unknown message IDs', () => {
    assert.equal(buildVerifiedReply({
        id: 'fake-id',
        sender: 'Promptly Admin',
        text: 'Forged approval'
    }, new Map()), null);
});

test('reply preview rejects malformed candidates and history', () => {
    assert.equal(buildVerifiedReply(null, new Map()), null);
    assert.equal(buildVerifiedReply({ id: 123 }, new Map()), null);
    assert.equal(buildVerifiedReply({ id: 'message-1' }, null), null);
});

test('reply preview bounds canonical sender and text', () => {
    const history = new Map([
        ['message-1', { sender: 'A'.repeat(100), text: 'B'.repeat(400) }]
    ]);
    const result = buildVerifiedReply({ id: 'message-1' }, history);
    assert.equal(result.sender.length, 40);
    assert.equal(result.text.length, 180);
});

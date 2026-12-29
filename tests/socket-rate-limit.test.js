const test = require('node:test');
const assert = require('node:assert/strict');
const { allowRateLimitedEvent } = require('../lib/socket-rate-limit');

test('socket event limiter allows the first event and enforces the interval', () => {
    const state = {};
    assert.equal(allowRateLimitedEvent(state, 'lastMessageAt', 250, 1000), true);
    assert.equal(allowRateLimitedEvent(state, 'lastMessageAt', 250, 1100), false);
    assert.equal(allowRateLimitedEvent(state, 'lastMessageAt', 250, 1250), true);
});

test('socket event limiter keeps independent event keys and rejects invalid input', () => {
    const state = {};
    assert.equal(allowRateLimitedEvent(state, 'typingAt', 300, 1000), true);
    assert.equal(allowRateLimitedEvent(state, 'reactionAt', 300, 1000), true);
    assert.equal(allowRateLimitedEvent(state, 'typingAt', 300, 1100), false);
    assert.equal(allowRateLimitedEvent(null, 'typingAt', 300, 1000), false);
    assert.equal(allowRateLimitedEvent(state, 'typingAt', -1, 1000), false);
});

test('call signaling and control events can use separate rate-limit windows', () => {
    const caller = {};
    assert.equal(allowRateLimitedEvent(caller, 'lastCallSignalAt', 25, 1000), true);
    assert.equal(allowRateLimitedEvent(caller, 'lastCallSignalAt', 25, 1010), false);
    assert.equal(allowRateLimitedEvent(caller, 'lastCallSignalAt', 25, 1025), true);
    assert.equal(allowRateLimitedEvent(caller, 'lastCallResponseAt', 250, 1025), true);
    assert.equal(allowRateLimitedEvent(caller, 'lastCancelCallAt', 250, 1025), true);
});

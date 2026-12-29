const test = require('node:test');
const assert = require('node:assert/strict');
const { allowRateLimitedEvent, allowRateLimitedBurst } = require('../lib/socket-rate-limit');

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

test('call control events use separate rate-limit windows', () => {
    const caller = {};
    assert.equal(allowRateLimitedEvent(caller, 'lastCallDescriptionAt', 1000, 1000), true);
    assert.equal(allowRateLimitedEvent(caller, 'lastCallDescriptionAt', 1000, 1500), false);
    assert.equal(allowRateLimitedEvent(caller, 'lastCallResponseAt', 250, 1500), true);
    assert.equal(allowRateLimitedEvent(caller, 'lastCancelCallAt', 250, 1500), true);
});

test('ICE candidate limiter allows an initial burst and refills gradually', () => {
    const caller = {};
    for (let i = 0; i < 40; i++) {
        assert.equal(allowRateLimitedBurst(caller, 'candidates', 40, 20, 1000), true);
    }
    assert.equal(allowRateLimitedBurst(caller, 'candidates', 40, 20, 1000), false);
    assert.equal(allowRateLimitedBurst(caller, 'candidates', 40, 20, 1050), true);
    assert.equal(allowRateLimitedBurst(caller, 'candidates', 40, 20, 1100), true);
    assert.equal(allowRateLimitedBurst(caller, 'candidates', 40, 20, 1100), false);
});

test('report submission attempts are throttled independently', () => {
    const reporter = {};
    assert.equal(allowRateLimitedEvent(reporter, 'lastReportAttemptAt', 5000, 1000), true);
    assert.equal(allowRateLimitedEvent(reporter, 'lastReportAttemptAt', 5000, 2000), false);
    assert.equal(allowRateLimitedEvent(reporter, 'lastReportAttemptAt', 5000, 6000), true);
});

test('image uploads have a stricter independent cooldown than text messages', () => {
    const sender = {};
    assert.equal(allowRateLimitedEvent(sender, 'lastMessageAt', 150, 1000), true);
    assert.equal(allowRateLimitedEvent(sender, 'lastImageAt', 2000, 1000), true);
    assert.equal(allowRateLimitedEvent(sender, 'lastMessageAt', 150, 1200), true);
    assert.equal(allowRateLimitedEvent(sender, 'lastImageAt', 2000, 2500), false);
    assert.equal(allowRateLimitedEvent(sender, 'lastImageAt', 2000, 3000), true);
});

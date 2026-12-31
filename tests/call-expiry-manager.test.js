'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { CallRegistry } = require('../lib/call-registry');
const { CallExpiryManager } = require('../lib/call-expiry-manager');

function fakeTimers() {
    const timers = [];
    return {
        timers,
        setTimeoutImpl(callback, delay) {
            const timer = { callback, delay, cleared: false };
            timers.push(timer);
            return timer;
        },
        clearTimeoutImpl(timer) { timer.cleared = true; }
    };
}

test('unanswered incoming call expires and notifies the room exactly once', () => {
    const registry = new CallRegistry(30_000);
    const requested = registry.request('room-a', 'alice', 'request-1', 1000);
    const timers = fakeTimers();
    const notifications = [];
    const expiry = new CallExpiryManager({
        callRegistry: registry,
        timeoutMs: 30_000,
        onExpired: (roomId, requestId) => notifications.push({ roomId, requestId }),
        ...timers
    });

    expiry.schedule('room-a', 'alice', requested.call.requestId);
    assert.equal(timers.timers[0].delay, 30_000);
    timers.timers[0].callback();

    assert.equal(registry.get('room-a'), null);
    assert.deepEqual(notifications, [{ roomId: 'room-a', requestId: 'request-1' }]);
    assert.equal(expiry.timers.size, 0);
});

test('accepting, declining, cancelling, or ending a call clears its expiry timer', () => {
    const registry = new CallRegistry();
    const timers = fakeTimers();
    const expiry = new CallExpiryManager({ callRegistry: registry, ...timers });

    registry.request('room-a', 'alice', 'accept-me');
    expiry.schedule('room-a', 'alice', 'accept-me');
    registry.respond('room-a', 'bob', 'accept-me', true);
    assert.equal(expiry.clear('room-a'), true);
    assert.equal(timers.timers[0].cleared, true);

    registry.end('room-a');
    registry.request('room-a', 'alice', 'decline-me');
    expiry.schedule('room-a', 'alice', 'decline-me');
    registry.respond('room-a', 'bob', 'decline-me', false);
    expiry.clear('room-a');
    assert.equal(timers.timers[1].cleared, true);

    registry.request('room-a', 'alice', 'cancel-me');
    expiry.schedule('room-a', 'alice', 'cancel-me');
    registry.cancel('room-a', 'alice', 'cancel-me');
    expiry.clear('room-a');
    assert.equal(timers.timers[2].cleared, true);

    registry.request('room-a', 'alice', 'end-me');
    expiry.schedule('room-a', 'alice', 'end-me');
    registry.end('room-a');
    expiry.clear('room-a');
    assert.equal(timers.timers[3].cleared, true);
});

test('a stale timer cannot expire a newer call in the same room', () => {
    const registry = new CallRegistry();
    const timers = fakeTimers();
    const notifications = [];
    const expiry = new CallExpiryManager({
        callRegistry: registry,
        onExpired: (_roomId, requestId) => notifications.push(requestId),
        ...timers
    });

    registry.request('room-a', 'alice', 'old-call');
    expiry.schedule('room-a', 'alice', 'old-call');
    registry.cancel('room-a', 'alice', 'old-call');
    registry.request('room-a', 'alice', 'new-call');
    expiry.schedule('room-a', 'alice', 'new-call');

    timers.timers[0].callback();
    assert.equal(registry.get('room-a').requestId, 'new-call');
    assert.deepEqual(notifications, []);
    assert.equal(expiry.timers.size, 1);
});

test('invalid expiry configuration and identifiers are rejected safely', () => {
    const registry = new CallRegistry();
    assert.throws(() => new CallExpiryManager({ callRegistry: registry, timeoutMs: 0 }), TypeError);
    const timers = fakeTimers();
    const expiry = new CallExpiryManager({ callRegistry: registry, ...timers });
    assert.equal(expiry.schedule('', 'alice', 'request'), false);
    assert.equal(expiry.clear('missing-room'), false);
});

const test = require('node:test');
const assert = require('node:assert/strict');
const { CallRegistry } = require('../lib/call-registry');

test('only one pending call can be requested in a room', () => {
    const calls = new CallRegistry(30_000);
    assert.equal(calls.request('room-a', 'alice', 'request-1', 1000).ok, true);
    assert.deepEqual(calls.request('room-a', 'bob', 'request-2', 1001), {
        ok: false,
        reason: 'busy'
    });
    assert.equal(calls.get('room-a', 1002).callerId, 'alice');
});

test('only the other participant can accept or decline the current request', () => {
    const calls = new CallRegistry();
    calls.request('room-a', 'alice', 'request-1', 1000);
    assert.equal(calls.respond('room-a', 'alice', 'request-1', true, 1001).ok, false);
    assert.equal(calls.respond('room-a', 'bob', 'wrong-id', true, 1001).ok, false);
    assert.equal(calls.respond('room-a', 'bob', 'request-1', true, 1001).accepted, true);
    assert.equal(calls.get('room-a').status, 'accepted');
    assert.equal(calls.respond('room-a', 'bob', 'request-1', false, 1002).ok, false);
});

test('declined, cancelled, and expired requests cannot be accepted later', () => {
    const calls = new CallRegistry(30_000);
    calls.request('room-a', 'alice', 'decline-me', 1000);
    assert.equal(calls.respond('room-a', 'bob', 'decline-me', false, 1001).ok, true);
    assert.equal(calls.get('room-a'), null);

    calls.request('room-a', 'alice', 'cancel-me', 2000);
    assert.equal(calls.cancel('room-a', 'alice', 'cancel-me', 2001) !== null, true);
    assert.equal(calls.respond('room-a', 'bob', 'cancel-me', true, 2002).ok, false);

    calls.request('room-a', 'alice', 'accepted-cancel', 2500);
    calls.respond('room-a', 'bob', 'accepted-cancel', true, 2501);
    assert.equal(calls.cancel('room-a', 'alice', 'accepted-cancel', 2502) !== null, true);
    assert.equal(calls.get('room-a'), null);

    calls.request('room-a', 'alice', 'expire-me', 3000);
    assert.equal(calls.get('room-a', 33_001), null);
});

test('caller cancellation still notifies the partner if the expiry timer races it', () => {
    const calls = new CallRegistry(30_000);
    calls.request('room-a', 'alice', 'late-cancel', 1000);
    const cancelled = calls.cancel('room-a', 'alice', 'late-cancel', 31_001);
    assert.equal(cancelled.requestId, 'late-cancel');
    assert.equal(calls.get('room-a'), null);
});

test('due invitations can be expired before another call action replaces them', () => {
    const calls = new CallRegistry(30_000);
    calls.request('room-a', 'alice', 'old-call', 1000);
    assert.equal(calls.expireIfDue('room-a', 30_999), null);
    assert.equal(calls.expireIfDue('room-a', 31_000).requestId, 'old-call');
    assert.equal(calls.get('room-a'), null);
});

test('only the matching ringing invitation can be explicitly expired', () => {
    const calls = new CallRegistry();
    calls.request('room-a', 'alice', 'request-1', 1000);
    assert.equal(calls.expire('room-a', 'alice', 'wrong-id'), null);
    assert.equal(calls.get('room-a', 1001).requestId, 'request-1');
    assert.equal(calls.expire('room-a', 'bob', 'request-1'), null);
    assert.equal(calls.expire('room-a', 'alice', 'request-1').requestId, 'request-1');
    assert.equal(calls.get('room-a'), null);

    calls.request('room-a', 'alice', 'accepted', 2000);
    calls.respond('room-a', 'bob', 'accepted', true, 2001);
    assert.equal(calls.expire('room-a', 'alice', 'accepted'), null);
    assert.equal(calls.get('room-a').status, 'accepted');
});

test('call cleanup is scoped to the room and socket', () => {
    const calls = new CallRegistry();
    calls.request('room-a', 'alice', 'one');
    calls.request('room-b', 'bob', 'two');
    calls.respond('room-b', 'charlie', 'two', true);
    assert.equal(calls.clearForSocket('alice').length, 1);
    assert.equal(calls.get('room-a'), null);
    assert.equal(calls.clearForSocket('charlie').length, 1);
    assert.equal(calls.get('room-b'), null);
});

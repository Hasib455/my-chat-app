'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const CallResponseGate = require('../public/call-response-gate');

test('buffers a call response that arrives before the request acknowledgement', () => {
    const gate = new CallResponseGate();
    gate.begin();
    const response = { requestId: 'request-1', accepted: true };

    assert.equal(gate.receive(response), null);
    assert.deepEqual(gate.setRequestId('request-1'), response);
    assert.equal(gate.receive(response), null);
});

test('delivers responses normally after the request acknowledgement', () => {
    const gate = new CallResponseGate();
    gate.begin();
    gate.setRequestId('request-2');
    const response = { requestId: 'request-2', accepted: false };
    assert.deepEqual(gate.receive(response), response);
});

test('discards stale or mismatched responses across successive calls', () => {
    const gate = new CallResponseGate();
    gate.begin();
    gate.receive({ requestId: 'old-request', accepted: true });
    assert.equal(gate.setRequestId('new-request'), null);
    assert.equal(gate.receive({ requestId: 'old-request', accepted: true }), null);
    assert.deepEqual(gate.receive({ requestId: 'new-request', accepted: true }), {
        requestId: 'new-request',
        accepted: true
    });
});

test('reset clears pending responses when a caller cancels before acknowledgement', () => {
    const gate = new CallResponseGate();
    gate.begin();
    gate.receive({ requestId: 'cancelled-request', accepted: true });
    gate.reset();
    assert.equal(gate.setRequestId('cancelled-request'), null);
});

test('invalid response data and request identifiers are ignored', () => {
    const gate = new CallResponseGate();
    gate.begin();
    assert.equal(gate.receive(null), null);
    assert.equal(gate.receive({ requestId: '', accepted: true }), null);
    assert.equal(gate.receive({ requestId: 'x', accepted: 'yes' }), null);
    assert.equal(gate.setRequestId(''), null);
});

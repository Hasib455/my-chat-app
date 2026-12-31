'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { create, isValid } = require('../public/call-request-id');

test('call request IDs use 128 bits of browser cryptographic randomness', () => {
    const id = create({
        getRandomValues(bytes) {
            for (let index = 0; index < bytes.length; index += 1) bytes[index] = index;
            return bytes;
        }
    });
    assert.equal(id, '000102030405060708090a0b0c0d0e0f');
    assert.equal(isValid(id), true);
});

test('server accepts only fixed-length hexadecimal call request IDs', () => {
    assert.equal(isValid('0123456789abcdef0123456789abcdef'), true);
    assert.equal(isValid('ABCDEF0123456789ABCDEF0123456789'), true);
    for (const value of [null, '', 'abc', 'g'.repeat(32), 'a'.repeat(31), 'a'.repeat(33), 123]) {
        assert.equal(isValid(value), false);
    }
});


test('server binds the supplied call request ID to the room registry and acknowledgement', () => {
    const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
    const start = server.indexOf("socket.on('call-request'");
    const end = server.indexOf("socket.on('call-response'", start);
    const handler = server.slice(start, end);
    assert.ok(start >= 0 && end > start);
    assert.ok(handler.indexOf('const requestId = data?.requestId') < handler.indexOf('callRegistry.request(roomId, socket.id, requestId)'));
    assert.match(handler, /isValidCallRequestId\(requestId\)/);
    assert.match(handler, /reply\(\{ ok: true, requestId \}\)/);
});

test('client knows the call request ID before sending and preserves an early acceptance', () => {
    const client = fs.readFileSync(path.join(__dirname, '..', 'public', 'client.js'), 'utf8');
    const assigned = client.indexOf('activeCallRequestId = requestId;', client.indexOf("document.getElementById('call-btn').onclick"));
    const emitted = client.indexOf("socket.timeout(8000).emit('call-request', { requestId }", assigned);
    assert.ok(assigned >= 0 && emitted > assigned);
    const ackGuard = client.indexOf('// A fast acceptance may already have moved the UI to connecting before this ack arrives.');
    assert.ok(ackGuard > emitted);
    assert.match(client.slice(ackGuard, ackGuard + 250), /if \(callStatus !== 'requesting'\) return;/);
    assert.doesNotMatch(client.slice(ackGuard, ackGuard + 250), /cancel-call/);
});

test('call request ID generation fails closed without cryptographic randomness', () => {
    assert.throws(() => create({}), /Secure random values are unavailable/);
});

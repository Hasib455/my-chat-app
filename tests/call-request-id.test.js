'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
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

test('call request ID generation fails closed without cryptographic randomness', () => {
    assert.throws(() => create({}), /Secure random values are unavailable/);
});

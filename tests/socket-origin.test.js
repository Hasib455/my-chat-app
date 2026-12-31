'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { isAllowedSocketOrigin } = require('../lib/socket-origin');

test('socket handshake accepts full same-origin browser connections', () => {
    assert.equal(isAllowedSocketOrigin('https://promptly.example', 'promptly.example', 'https'), true);
    assert.equal(isAllowedSocketOrigin('http://localhost:3000', 'localhost:3000', 'http'), true);
});

test('socket handshake rejects cross-host and cross-scheme origins', () => {
    assert.equal(isAllowedSocketOrigin('https://attacker.example', 'promptly.example', 'https'), false);
    assert.equal(isAllowedSocketOrigin('http://promptly.example', 'promptly.example', 'https'), false);
    assert.equal(isAllowedSocketOrigin('https://promptly.example', 'promptly.example', 'http'), false);
});

test('socket handshake rejects malformed and unsafe origins', () => {
    assert.equal(isAllowedSocketOrigin('null', 'promptly.example', 'https'), false);
    assert.equal(isAllowedSocketOrigin('javascript:alert(1)', 'promptly.example', 'https'), false);
    assert.equal(isAllowedSocketOrigin('https://user@promptly.example', 'promptly.example', 'https'), false);
    assert.equal(isAllowedSocketOrigin('https://promptly.example:444', 'promptly.example', 'https'), false);
});

test('socket handshake permits clients that do not send an Origin header', () => {
    assert.equal(isAllowedSocketOrigin(undefined, 'promptly.example', 'https'), true);
    assert.equal(isAllowedSocketOrigin('', 'promptly.example', 'https'), true);
});

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { isAllowedSocketOrigin } = require('../lib/socket-origin');

test('socket handshake accepts same-origin browser connections', () => {
    assert.equal(isAllowedSocketOrigin('https://promptly.example', 'promptly.example'), true);
    assert.equal(isAllowedSocketOrigin('http://localhost:3000', 'localhost:3000'), true);
});

test('socket handshake rejects cross-origin, malformed and unsafe origins', () => {
    assert.equal(isAllowedSocketOrigin('https://attacker.example', 'promptly.example'), false);
    assert.equal(isAllowedSocketOrigin('null', 'promptly.example'), false);
    assert.equal(isAllowedSocketOrigin('javascript:alert(1)', 'promptly.example'), false);
    assert.equal(isAllowedSocketOrigin('https://user@promptly.example', 'promptly.example'), false);
    assert.equal(isAllowedSocketOrigin('https://promptly.example:444', 'promptly.example'), false);
});

test('socket handshake permits clients that do not send an Origin header', () => {
    assert.equal(isAllowedSocketOrigin(undefined, 'promptly.example'), true);
    assert.equal(isAllowedSocketOrigin('', 'promptly.example'), true);
});

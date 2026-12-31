'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('an unconfigured AI provider does not consume room quota or unlock quota bypass', () => {
    const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
    const unlockStart = server.indexOf("socket.on('unlock-ai-limits'");
    const unlockEnd = server.indexOf("socket.on('send-message'", unlockStart);
    const unlockHandler = server.slice(unlockStart, unlockEnd);
    assert.ok(unlockStart >= 0 && unlockEnd > unlockStart);
    assert.ok(unlockHandler.indexOf('if (!ai)') < unlockHandler.indexOf('const expectedBuffer'));
    assert.match(unlockHandler, /The shared AI assistant is not configured right now/);

    const messageStart = server.indexOf("socket.on('send-message'");
    const reportStart = server.indexOf("socket.on('submit-report'", messageStart);
    const messageHandler = server.slice(messageStart, reportStart);
    const unavailableGuard = messageHandler.indexOf('if (!ai)');
    const quotaIncrement = messageHandler.indexOf('usage.count += 1');
    assert.ok(unavailableGuard >= 0 && quotaIncrement > unavailableGuard);
    assert.match(messageHandler.slice(unavailableGuard, quotaIncrement), /The shared AI assistant is not configured right now/);
    assert.doesNotMatch(messageHandler, /Gemini is not configured on the server/);
});

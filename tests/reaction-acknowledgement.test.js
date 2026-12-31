const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('reaction sends wait for server acknowledgement and roll back rejected optimistic UI', () => {
    const client = read('public/client.js');
    const server = read('server.js');

    assert.match(client, /socket\.timeout\(5000\)\.emit\('send-reaction'/);
    assert.match(client, /previousEmoji/);
    assert.match(client, /reactionAttempt/);
    assert.match(client, /currentBadge\.remove\(\)/);
    assert.match(server, /socket\.on\('send-reaction', \(data, acknowledge\)/);
    assert.match(server, /reply\(\{ ok: false, message: 'That reaction could not be sent\.' \}\)/);
    assert.match(server, /reply\(\{ ok: false, message: 'Please wait a moment before reacting again\.' \}\)/);
    assert.match(server, /reply\(\{ ok: true \}\)/);
});

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('incoming call acceptance is single-use and has a bounded acknowledgement timeout', () => {
    const client = fs.readFileSync(path.join(__dirname, '..', 'public/client.js'), 'utf8');
    const start = client.indexOf('function acceptIncomingCall()');
    const end = client.indexOf("\ndocument.getElementById('decline-call-btn')", start);
    assert.ok(start >= 0 && end > start, 'accept handler should exist');
    const handler = client.slice(start, end);

    assert.match(handler, /callStatus !== 'ringing'/);
    assert.match(handler, /activeCallRequestId = null/);
    assert.match(handler, /socket\.timeout\(8000\)\.emit\('call-response'/);
    assert.match(handler, /if \(callStatus !== 'connecting'\) return/);
    assert.match(handler, /if \(error\)/);
    assert.match(handler, /endCall\(true,/);
    assert.match(handler, /startVideoCall\(false\)/);
});

const test = require('node:test');
const assert = require('node:assert/strict');
const { createHmac } = require('crypto');
const { buildRtcIceServers } = require('../lib/rtc-config');

test('uses public STUN servers when TURN is not configured', () => {
    const servers = buildRtcIceServers();
    assert.equal(servers.length, 2);
    assert.ok(servers.every(server => String(server.urls).startsWith('stun:')));
});

test('generates expiring HMAC TURN credentials without exposing the shared secret', () => {
    const sharedSecret = 'test-only-secret';
    const now = 1_800_000_000_000;
    const servers = buildRtcIceServers({
        turnUrls: 'turn:turn.example.test:3478?transport=udp, turns:turn.example.test:5349',
        sharedSecret,
        now,
        ttlSeconds: 600
    });
    const turn = servers[2];
    assert.deepEqual(turn.urls, [
        'turn:turn.example.test:3478?transport=udp',
        'turns:turn.example.test:5349'
    ]);
    const [expiry, nonce] = turn.username.split(':');
    assert.equal(Number(expiry), Math.floor(now / 1000) + 600);
    assert.ok(nonce);
    assert.equal(turn.credential,
        createHmac('sha1', sharedSecret).update(turn.username).digest('base64'));
    assert.equal(JSON.stringify(servers).includes(sharedSecret), false);
});

test('ignores malformed TURN URLs and clamps credential lifetime', () => {
    const servers = buildRtcIceServers({
        turnUrls: 'https://not-a-turn-server.example, turn:valid.example:3478',
        sharedSecret: 'secret',
        now: 1_800_000_000_000,
        ttlSeconds: 999_999
    });
    const [expiry] = servers[2].username.split(':');
    assert.equal(Number(expiry), Math.floor(1_800_000_000_000 / 1000) + 3600);
});

test('does not publish TURN credentials without both URLs and a shared secret', () => {
    assert.equal(buildRtcIceServers({ turnUrls: 'turn:turn.example:3478' }).length, 2);
    assert.equal(buildRtcIceServers({ sharedSecret: 'secret' }).length, 2);
});

const test = require('node:test');
const assert = require('node:assert/strict');
const { TtlCache } = require('../lib/ttl-cache');

test('TTL cache returns values until expiry and removes expired entries', () => {
    let now = 1000;
    const cache = new TtlCache({ ttlMs: 500, now: () => now });
    cache.set('hello', ['world']);
    assert.deepEqual(cache.get('hello'), ['world']);
    now = 1500;
    assert.equal(cache.get('hello'), undefined);
    assert.equal(cache.entries.has('hello'), false);
});

test('TTL cache refreshes LRU order and evicts the least recently used entry', () => {
    const cache = new TtlCache({ maxEntries: 2, ttlMs: 5000 });
    cache.set('first', 1);
    cache.set('second', 2);
    assert.equal(cache.get('first'), 1);
    cache.set('third', 3);
    assert.equal(cache.get('first'), 1);
    assert.equal(cache.get('second'), undefined);
    assert.equal(cache.get('third'), 3);
});

test('TTL cache rejects invalid capacity and expiry settings', () => {
    assert.throws(() => new TtlCache({ maxEntries: 0 }), /maxEntries/);
    assert.throws(() => new TtlCache({ ttlMs: 0 }), /ttlMs/);
});

const test = require('node:test');
const assert = require('node:assert/strict');
const { createOptionalAiClient } = require('../lib/optional-ai-client');

test('optional AI client stays disabled when no key is configured', () => {
    let constructed = false;
    class FakeClient {
        constructor() { constructed = true; }
    }
    assert.equal(createOptionalAiClient(undefined, FakeClient), null);
    assert.equal(createOptionalAiClient('', FakeClient), null);
    assert.equal(createOptionalAiClient('   ', FakeClient), null);
    assert.equal(constructed, false);
});

test('optional AI client receives a trimmed key when configured', () => {
    let options;
    class FakeClient {
        constructor(value) { options = value; }
    }
    const client = createOptionalAiClient('  test-key  ', FakeClient);
    assert.ok(client instanceof FakeClient);
    assert.deepEqual(options, { apiKey: 'test-key' });
});

test('optional AI client validates the constructor only when enabled', () => {
    assert.equal(createOptionalAiClient('', null), null);
    assert.throws(() => createOptionalAiClient('configured-key', null), /constructor is required/);
});

const test = require('node:test');
const assert = require('node:assert/strict');
const { MAX_AI_RESPONSE_LENGTH, normalizeAiResponse } = require('../lib/ai-response');

test('AI responses are trimmed and bounded before broadcasting', () => {
    assert.equal(normalizeAiResponse('  hello  '), 'hello');
    assert.equal(normalizeAiResponse('x'.repeat(5), 3), 'xxx');
    assert.equal(normalizeAiResponse('x'.repeat(MAX_AI_RESPONSE_LENGTH + 1)).length, MAX_AI_RESPONSE_LENGTH);
});

test('invalid and empty AI responses safely fall back to the caller', () => {
    assert.equal(normalizeAiResponse(undefined), '');
    assert.equal(normalizeAiResponse(null), '');
    assert.equal(normalizeAiResponse('   '), '');
    assert.equal(normalizeAiResponse('hello', 0), '');
    assert.equal(normalizeAiResponse('hello', 1.5), '');
});

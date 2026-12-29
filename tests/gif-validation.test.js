const test = require('node:test');
const assert = require('node:assert/strict');
const { isSafeTenorMediaUrl } = require('../lib/gif-validation');

test('GIF messages accept only HTTPS Tenor media GIF URLs', () => {
    assert.equal(isSafeTenorMediaUrl('https://media.tenor.com/abc/tenor.gif'), true);
    assert.equal(isSafeTenorMediaUrl('http://media.tenor.com/abc/tenor.gif'), false);
    assert.equal(isSafeTenorMediaUrl('https://example.com/tenor.gif'), false);
    assert.equal(isSafeTenorMediaUrl('https://media.tenor.com.evil.example/a.gif'), false);
    assert.equal(isSafeTenorMediaUrl('https://media.tenor.com/a/tenor.png'), false);
    assert.equal(isSafeTenorMediaUrl('javascript:alert(1)'), false);
    assert.equal(isSafeTenorMediaUrl('https://user:pass@media.tenor.com/a.gif'), false);
    assert.equal(isSafeTenorMediaUrl('x'.repeat(2049)), false);
});

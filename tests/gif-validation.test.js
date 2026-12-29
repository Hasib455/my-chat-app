const test = require('node:test');
const assert = require('node:assert/strict');
const { isSafeGiphyMediaUrl } = require('../lib/gif-validation');

test('GIF messages accept only HTTPS GIPHY media URLs', () => {
    assert.equal(isSafeGiphyMediaUrl('https://media.giphy.com/media/abc/giphy.gif'), true);
    assert.equal(isSafeGiphyMediaUrl('https://media0.giphy.com/media/abc/200w.gif'), true);
    assert.equal(isSafeGiphyMediaUrl('http://media.giphy.com/media/abc/giphy.gif'), false);
    assert.equal(isSafeGiphyMediaUrl('https://example.com/giphy.gif'), false);
    assert.equal(isSafeGiphyMediaUrl('https://media.giphy.com.evil.example/a.gif'), false);
    assert.equal(isSafeGiphyMediaUrl('https://media.giphy.com/a/giphy.png'), false);
    assert.equal(isSafeGiphyMediaUrl('javascript:alert(1)'), false);
    assert.equal(isSafeGiphyMediaUrl('https://user:pass@media.giphy.com/a.gif'), false);
    assert.equal(isSafeGiphyMediaUrl('x'.repeat(2049)), false);
});

test('chat renderer accepts GIPHY media hosts rather than legacy Tenor-only hosts', () => {
    const clientSource = require('node:fs').readFileSync(require('node:path').join(__dirname, '../public/client.js'), 'utf8');
    assert.ok(clientSource.includes('/^media\\\\d*\\\\.giphy\\\\.com$/i.test'));
    assert.doesNotMatch(clientSource, /media\\.tenor\\.com/);
});

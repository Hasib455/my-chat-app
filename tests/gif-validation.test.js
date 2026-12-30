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

test('browser GIF validator accepts GIPHY media hosts and rejects unsafe URLs', () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const vm = require('node:vm');
    const clientSource = fs.readFileSync(path.join(__dirname, '../public/client.js'), 'utf8');
    const helper = clientSource.match(/function isSafeGiphyMediaUrl\(value\) \{[\s\S]*?\n\}/);
    assert.ok(helper, 'browser GIF validator must exist');
    const validate = vm.runInNewContext(helper[0] + '; isSafeGiphyMediaUrl', { URL });
    assert.equal(validate('https://media.giphy.com/media/abc/giphy.gif'), true);
    assert.equal(validate('https://media0.giphy.com/media/abc/200w.gif'), true);
    assert.equal(validate('https://media.giphy.com.evil.example/a.gif'), false);
    assert.equal(validate('http://media.giphy.com/media/abc/giphy.gif'), false);
    assert.equal(validate('https://example.com/giphy.gif'), false);
    assert.equal(validate('https://media.giphy.com/a.png'), false);
    const indexSource = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
    assert.match(indexSource, /client\.js\?v=promptly-header-popover-accent-1/);
});

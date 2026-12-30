const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const publicDir = path.join(__dirname, '..', 'public');

test('Sticker Studio is local-first and uses the existing safe image-message transport', () => {
    const html = fs.readFileSync(path.join(publicDir, 'index.html'), 'utf8');
    const client = fs.readFileSync(path.join(publicDir, 'client.js'), 'utf8');
    const css = fs.readFileSync(path.join(publicDir, 'style.css'), 'utf8');
    assert.match(html, /id="sticker-btn"/);
    assert.match(html, /id="sticker-dialog"/);
    assert.match(html, /id="sticker-caption"/);
    assert.match(html, /data-sticker-emoji="🦝"/);
    assert.match(client, /function renderStickerPreview\(\)/);
    assert.match(client, /stickerCanvas\.toDataURL\('image\/png'\)/);
    assert.match(client, /socket\.emit\('send-message', \{ type: 'image', text: stickerDataUrl \}\)/);
    assert.match(css, /\.sticker-preview-frame/);
    assert.match(html, /no image API, upload or extra service/);
});

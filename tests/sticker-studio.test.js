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

test('mobile composer groups media actions under one accessible attachment menu', () => {
    const html = fs.readFileSync(path.join(publicDir, 'index.html'), 'utf8');
    const css = fs.readFileSync(path.join(publicDir, 'style.css'), 'utf8');
    const client = fs.readFileSync(path.join(publicDir, 'client.js'), 'utf8');
    assert.match(html, /id="attachment-toggle"[^>]*aria-haspopup="menu"/);
    assert.match(html, /id="attachment-menu"[^>]*role="menu"/);
    assert.match(html, /style\.css\?v=promptly-chat-experience-1/);
    assert.match(html, /client\.js\?v=promptly-chat-experience-1/);
    for (const id of ['image-btn', 'gif-btn', 'record-btn', 'sticker-btn']) {
        assert.match(html, new RegExp('id="' + id + '"'));
    }
    assert.match(html, /id="send-btn"[^>]*aria-label="Send message"/);
    assert.match(css, /#send-btn svg/);
    assert.match(css, /#send-btn\s*\{[^}]*height:\s*42px/s);
    assert.match(client, /ArrowDown/);
    assert.match(html, /id="emoji-toggle"[^>]*aria-controls="emoji-bar"/);
    assert.match(html, /id="emoji-bar"[^>]*role="group"[^>]*hidden/);
    assert.match(client, /menuItem\.id === 'emoji-toggle'/);
    assert.match(client, /emojiBar\.querySelector\('button'\)\?\.focus\(\)/);
    assert.match(css, /#emoji-bar\[hidden\]\s*\{\s*display:\s*none\s*!important/s);
    assert.match(client, /ArrowUp/);
    assert.match(client, /event\.key === 'Escape' && !attachmentMenu\.hidden/);
    assert.match(client, /if \(willOpen\) attachmentMenu\.querySelector/);
});

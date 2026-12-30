const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('Atelier ambient lighting and focus states use warm neutral accents', () => {
    const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');
    assert.match(css, /rgba\(190,157,94,\.14\)/);
    assert.match(css, /rgba\(190,157,94,\.18\)/);
    assert.match(css, /rgba\(165,132,73,\.25\)/);
});

test('personal studio exposes curated palettes and keeps custom wallpapers local', () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
    const client = fs.readFileSync(path.join(__dirname, '..', 'public', 'client.js'), 'utf8');
    const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');
    for (const palette of ['atelier', 'midnight', 'aurora', 'rose', 'forest']) {
        assert.match(html, new RegExp('data-palette-choice="' + palette + '"'));
    }
    assert.match(client, /saveWallpaperBlob\(blob\)/);
    assert.match(client, /indexedDB\.open\('PromptlyLocalMedia', 1\)/);
    assert.match(client, /localStorage\.setItem\('Promptly-palette'/);
    assert.match(css, /#chat-container\.has-wallpaper/);
    assert.match(html, /style\.css\?v=promptly-header-popover-accent-1/);
});

test('GIF picker and appearance controls are present in the main document', () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
    assert.match(html, /id="gif-dialog"/);
    assert.match(html, /id="appearance-dialog"/);
    assert.match(html, /id="gif-btn"/);
});

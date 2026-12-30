const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const publicDir = path.join(__dirname, '..', 'public');

test('browser chrome theme color follows the selected palette and light/dark mode', () => {
    const html = fs.readFileSync(path.join(publicDir, 'index.html'), 'utf8');
    const client = fs.readFileSync(path.join(publicDir, 'client.js'), 'utf8');
    for (const palette of ['atelier', 'midnight', 'aurora', 'rose', 'forest']) {
        assert.ok(client.includes(palette + ": { dark: '"), 'missing browser theme colors for ' + palette);
    }
    const modeBlock = client.slice(client.indexOf('function applyThemeMode'), client.indexOf('function applyPalette'));
    const paletteBlock = client.slice(client.indexOf('function applyPalette'), client.indexOf('function applyWallpaper'));
    assert.ok(modeBlock.includes('syncBrowserThemeColor();'));
    assert.ok(paletteBlock.includes('syncBrowserThemeColor();'));
    assert.match(client, /function syncBrowserThemeColor\(\)/);
    assert.match(html, /name="theme-color" content="#090a0d"/);
});

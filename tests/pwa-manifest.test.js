const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const publicDir = path.join(__dirname, '..', 'public');

test('Promptly web app manifest is valid and points to a shipped icon', () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(publicDir, 'manifest.webmanifest'), 'utf8'));
    assert.equal(manifest.name, 'Promptly');
    assert.equal(manifest.short_name, 'Promptly');
    assert.equal(manifest.start_url, '/');
    assert.equal(manifest.scope, '/');
    assert.equal(manifest.display, 'standalone');
    assert.equal(manifest.background_color, '#090a0d');
    assert.equal(manifest.theme_color, '#090a0d');
    assert.ok(Array.isArray(manifest.icons) && manifest.icons.length > 0);
    assert.ok(manifest.icons.some((icon) => icon.src === '/favicon.png' && icon.type === 'image/png'));
    for (const icon of manifest.icons) {
        assert.ok(icon.src.startsWith('/'));
        assert.ok(fs.existsSync(path.join(publicDir, icon.src.slice(1))), `Missing app icon: ${icon.src}`);
    }
});

test('main page advertises standalone mobile web app support', () => {
    const html = fs.readFileSync(path.join(publicDir, 'index.html'), 'utf8');
    assert.match(html, /rel="manifest" href="\/manifest\.webmanifest"/);
    assert.match(html, /name="apple-mobile-web-app-capable" content="yes"/);
    assert.match(html, /name="mobile-web-app-capable" content="yes"/);
    assert.ok(html.includes('name="theme-color" content="#090a0d"'));
    assert.ok(html.includes('rel="apple-touch-icon" href="/favicon.png"'));
    assert.ok(html.includes('style.css?v=promptly-header-popover-accent-1'));
});

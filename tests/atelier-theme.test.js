const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('Atelier theme uses champagne accents in both colour schemes', () => {
    const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');
    assert.match(css, /--accent:\\s*#d7bd86/);
    assert.match(css, /--accent-strong:\\s*#b99a61/);
    assert.match(css, /\\[data-theme="light"\\][\\s\\S]*?--accent:\\s*#8a6b35/);
    assert.match(css, /--bubble-me:\\s*linear-gradient\\(125deg,#e4d0a6,#b99a61 72%,#967847\\)/);
});

test('Atelier theme respects reduced-motion preferences', () => {
    const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');
    assert.match(css, /@media \\(prefers-reduced-motion: reduce\\)/);
    assert.match(css, /animation-duration:\\s*\\.01ms !important/);
    assert.match(css, /transition-duration:\\s*\\.01ms !important/);
});

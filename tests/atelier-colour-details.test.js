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


test('main document busts the Atelier stylesheet cache after visual updates', () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
    assert.match(html, /style\\.css\\?v=atelier-final-1/);
});

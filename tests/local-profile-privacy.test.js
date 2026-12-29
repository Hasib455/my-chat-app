const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const publicDir = path.join(__dirname, '..', 'public');
const html = fs.readFileSync(path.join(publicDir, 'index.html'), 'utf8');
const client = fs.readFileSync(path.join(publicDir, 'client.js'), 'utf8');

test('setup page exposes an accessible clear-saved-profile control', () => {
    assert.match(html, /id="clear-saved-profile"[^>]*hidden/);
    assert.match(html, /id="saved-profile-status"[^>]*role="status"[^>]*aria-live="polite"/);
});

test('clear-saved-profile removes only the saved name and interests', () => {
    assert.match(client, /localStorage\.removeItem\('Promptly-name'\)/);
    assert.match(client, /localStorage\.removeItem\('Promptly-interests'\)/);
    assert.match(client, /savedProfileStatus\.textContent = 'Your saved name and interests were cleared from this device\.'/);
});

test('privacy notice explains how to clear locally saved profile details', () => {
    const privacy = fs.readFileSync(path.join(publicDir, 'privacy.html'), 'utf8');
    assert.match(privacy, /“Clear saved details” control/);
    assert.match(privacy, /does not change your theme preference/);
});

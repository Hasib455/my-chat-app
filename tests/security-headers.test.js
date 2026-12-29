const test = require('node:test');
const assert = require('node:assert/strict');
const { CONTENT_SECURITY_POLICY, securityHeaders } = require('../lib/security-headers');

test('security headers apply a restrictive content security policy', () => {
    const headers = {};
    let continued = false;
    securityHeaders(
        { headers: {}, path: '/', secure: false },
        { setHeader: (name, value) => { headers[name] = value; } },
        () => { continued = true; }
    );
    assert.match(headers['Content-Security-Policy'], /default-src 'self'/);
    assert.match(headers['Content-Security-Policy'], /script-src 'self'/);
    assert.match(headers['Content-Security-Policy'], /object-src 'none'/);
    assert.match(headers['Content-Security-Policy'], /frame-ancestors 'none'/);
    assert.match(headers['Content-Security-Policy'], /connect-src 'self' ws: wss:/);
    assert.match(headers['Content-Security-Policy'], /img-src 'self' data: blob: https:\/\/media\.tenor\.com/);
    assert.doesNotMatch(headers['Content-Security-Policy'], /connect-src[^;]*https:/);
    assert.equal(headers['X-Content-Type-Options'], 'nosniff');
    assert.equal(headers['X-Frame-Options'], 'DENY');
    assert.equal(headers['Strict-Transport-Security'], undefined);
    assert.equal(continued, true);
    assert.ok(CONTENT_SECURITY_POLICY.length > 100);
});

test('security headers enable HSTS behind the HTTPS reverse proxy and disable API caching', () => {
    const headers = {};
    securityHeaders(
        { headers: { 'x-forwarded-proto': 'https,http' }, path: '/api/moderation/reports', secure: false },
        { setHeader: (name, value) => { headers[name] = value; } },
        () => {}
    );
    assert.equal(headers['Strict-Transport-Security'], 'max-age=31536000');
    assert.equal(headers['Cache-Control'], 'no-store');
});

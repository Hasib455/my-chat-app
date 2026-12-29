const test = require('node:test');
const assert = require('node:assert/strict');
const { createRateLimiter } = require('../lib/http-rate-limit');

function request(ip = '203.0.113.1') {
    return { ip, socket: { remoteAddress: ip } };
}
function response() {
    return {
        headers: {},
        statusCode: 200,
        body: null,
        setHeader(name, value) { this.headers[name] = value; return this; },
        status(code) { this.statusCode = code; return this; },
        json(value) { this.body = value; return this; }
    };
}

test('rate limiter allows requests up to the configured limit', () => {
    const limit = createRateLimiter({ limit: 2, windowMs: 1000 });
    let calls = 0;
    for (let i = 0; i < 2; i++) limit(request(), response(), () => calls++);
    assert.equal(calls, 2);
});

test('rate limiter returns 429 and Retry-After after the limit', () => {
    const limit = createRateLimiter({ limit: 1, windowMs: 60_000 });
    limit(request(), response(), () => {});
    const res = response();
    limit(request(), res, () => assert.fail('blocked request must not continue'));
    assert.equal(res.statusCode, 429);
    assert.equal(res.headers['Retry-After'], '60');
    assert.equal(res.body.retryAfterSeconds, 60);
});

test('rate limits are isolated by client key', () => {
    const limit = createRateLimiter({ limit: 1, windowMs: 60_000 });
    limit(request('203.0.113.1'), response(), () => {});
    let allowed = false;
    limit(request('203.0.113.2'), response(), () => { allowed = true; });
    assert.equal(allowed, true);
});

test('invalid limiter configuration is rejected', () => {
    assert.throws(() => createRateLimiter({ limit: 0, windowMs: 1000 }), TypeError);
    assert.throws(() => createRateLimiter({ limit: 1, windowMs: 0 }), TypeError);
});

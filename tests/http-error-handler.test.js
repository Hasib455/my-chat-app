'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createSafeHttpErrorHandler } = require('../lib/http-error-handler');

function invoke(error, { headersSent = false } = {}) {
    const response = {
        headersSent,
        statusCode: 200,
        body: null,
        status(code) { this.statusCode = code; return this; },
        json(body) { this.body = body; return this; }
    };
    const logged = [];
    let forwarded = null;
    const handler = createSafeHttpErrorHandler({
        logger: { error: (...args) => logged.push(args) }
    });
    handler(error, {}, response, (value) => { forwarded = value; });
    return { response, logged, forwarded };
}

test('oversized JSON bodies receive a bounded 413 JSON response', () => {
    const { response, logged } = invoke({ type: 'entity.too.large', message: 'private parser detail' });
    assert.equal(response.statusCode, 413);
    assert.deepEqual(response.body, { error: 'Request body is too large.' });
    assert.equal(logged.length, 0);
});

test('malformed JSON receives a bounded 400 JSON response', () => {
    const { response, logged } = invoke({ type: 'entity.parse.failed', message: 'private parser detail' });
    assert.equal(response.statusCode, 400);
    assert.deepEqual(response.body, { error: 'Request body is invalid.' });
    assert.equal(logged.length, 0);
});

test('unexpected errors receive a generic 500 response without exposing details', () => {
    const { response, logged } = invoke(new Error('database password or stack detail'));
    assert.equal(response.statusCode, 500);
    assert.deepEqual(response.body, { error: 'The request could not be completed.' });
    assert.equal(logged.length, 1);
    assert.equal(logged[0][1], 'database password or stack detail');
});

test('errors are forwarded when response headers have already been sent', () => {
    const error = new Error('late stream failure');
    const { forwarded } = invoke(error, { headersSent: true });
    assert.equal(forwarded, error);
});

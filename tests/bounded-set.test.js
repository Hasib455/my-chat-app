'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const BoundedSet = require('../public/bounded-set');

test('bounded set evicts the oldest entry when capacity is exceeded', () => {
    const values = new BoundedSet(3);
    values.add('one').add('two').add('three').add('four');

    assert.deepEqual([...values], ['two', 'three', 'four']);
    assert.equal(values.size, 3);
});

test('adding an existing value does not refresh its age', () => {
    const values = new BoundedSet(2);
    values.add('old').add('new').add('old').add('latest');

    assert.deepEqual([...values], ['new', 'latest']);
});

test('invalid capacity falls back to a safe default', () => {
    assert.equal(new BoundedSet(0).limit, 200);
    assert.equal(new BoundedSet(Number.POSITIVE_INFINITY).limit, 200);
});

test('read-receipt queue is bounded, excludes AI messages, and resets between chats', () => {
    const client = fs.readFileSync(path.join(__dirname, '..', 'public', 'client.js'), 'utf8');
    const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');

    assert.match(html, /bounded-set\.js/);
    assert.match(client, /new window\.PromptlyBoundedSet\(200\)/);
    assert.match(client, /data\?\.sender !== 'Promptly ✨'/);
    assert.match(client, /pendingSeenMessageIds\.clear\(\)/);
});

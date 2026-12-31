'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createModerationSchemaGate } = require('../lib/moderation-schema-gate');

test('moderation schema initialization retries after a transient database failure', async () => {
    let now = 1000;
    let attempts = 0;
    let readyEvents = 0;
    const errors = [];
    const gate = createModerationSchemaGate({
        pool: { async query(sql) {
            assert.equal(sql, 'CREATE TABLE test');
            attempts += 1;
            if (attempts === 1) throw new Error('temporary database outage');
            return { rowCount: 0 };
        } },
        schemaSql: 'CREATE TABLE test',
        retryDelayMs: 5000,
        now: () => now,
        onReady: () => { readyEvents += 1; },
        onError: (error) => errors.push(error.message)
    });

    assert.equal(await gate.ensureReady(), false);
    assert.equal(gate.isReady(), false);
    assert.equal(await gate.ensureReady(), false);
    assert.equal(attempts, 1);
    now += 5000;
    assert.equal(await gate.ensureReady(), true);
    assert.equal(gate.isReady(), true);
    assert.equal(await gate.ensureReady(), true);
    assert.equal(attempts, 2);
    assert.equal(readyEvents, 1);
    assert.deepEqual(errors, ['temporary database outage']);
});

test('concurrent moderation requests share one schema initialization attempt', async () => {
    let attempts = 0;
    let release;
    const gate = createModerationSchemaGate({
        pool: { query() {
            attempts += 1;
            return new Promise((resolve) => { release = resolve; });
        } },
        schemaSql: 'CREATE TABLE test'
    });

    const first = gate.ensureReady();
    const second = gate.ensureReady();
    await Promise.resolve();
    assert.equal(attempts, 1);
    release({ rowCount: 0 });
    assert.deepEqual(await Promise.all([first, second]), [true, true]);
    assert.equal(gate.isReady(), true);
});

test('moderation schema gate stays unavailable without a configured database', async () => {
    const gate = createModerationSchemaGate({ pool: null, schemaSql: '' });
    assert.equal(await gate.ensureReady(), false);
    assert.equal(gate.isReady(), false);
});

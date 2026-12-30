const test = require('node:test');
const assert = require('node:assert/strict');
const { RollingWindowBudget } = require('../lib/rolling-window-budget');

test('rolling window budget enforces the limit and reports retry time', () => {
    let now = 1000;
    const budget = new RollingWindowBudget({ limit: 2, windowMs: 1000, now: () => now });
    assert.equal(budget.tryConsume(), true);
    assert.equal(budget.tryConsume(), true);
    assert.equal(budget.tryConsume(), false);
    assert.equal(budget.retryAfterSeconds(), 1);
    now = 2000;
    assert.equal(budget.tryConsume(), true);
    assert.equal(budget.retryAfterSeconds(), 0);
});

test('rolling window budget expires requests at the exact window boundary', () => {
    let now = 5000;
    const budget = new RollingWindowBudget({ limit: 1, windowMs: 500, now: () => now });
    assert.equal(budget.tryConsume(), true);
    now = 5499;
    assert.equal(budget.tryConsume(), false);
    now = 5500;
    assert.equal(budget.tryConsume(), true);
});

test('rolling window budget validates configuration', () => {
    assert.throws(() => new RollingWindowBudget({ limit: 0 }), /limit/);
    assert.throws(() => new RollingWindowBudget({ windowMs: 0 }), /windowMs/);
    assert.throws(() => new RollingWindowBudget({ now: 1 }), /now/);
});

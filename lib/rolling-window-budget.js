'use strict';

/** Enforces a fixed rolling request budget without external storage. */
class RollingWindowBudget {
    constructor({ limit = 70, windowMs = 60 * 60 * 1000, now = Date.now } = {}) {
        if (!Number.isInteger(limit) || limit < 1) throw new TypeError('limit must be a positive integer.');
        if (!Number.isFinite(windowMs) || windowMs < 1) throw new TypeError('windowMs must be a positive number.');
        if (typeof now !== 'function') throw new TypeError('now must be a function.');
        this.limit = limit;
        this.windowMs = windowMs;
        this.now = now;
        this.timestamps = [];
    }

    prune(now = this.now()) {
        const cutoff = now - this.windowMs;
        while (this.timestamps.length && this.timestamps[0] <= cutoff) this.timestamps.shift();
    }

    tryConsume() {
        const now = this.now();
        this.prune(now);
        if (this.timestamps.length >= this.limit) return false;
        this.timestamps.push(now);
        return true;
    }

    retryAfterSeconds() {
        const now = this.now();
        this.prune(now);
        if (this.timestamps.length < this.limit) return 0;
        return Math.max(1, Math.ceil((this.timestamps[0] + this.windowMs - now) / 1000));
    }
}

module.exports = { RollingWindowBudget };

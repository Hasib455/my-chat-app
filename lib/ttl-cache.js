'use strict';

/** A small bounded TTL cache with least-recently-used eviction. */
class TtlCache {
    constructor({ maxEntries = 100, ttlMs = 5 * 60 * 1000, now = Date.now } = {}) {
        if (!Number.isInteger(maxEntries) || maxEntries < 1) throw new TypeError('maxEntries must be a positive integer.');
        if (!Number.isFinite(ttlMs) || ttlMs < 1) throw new TypeError('ttlMs must be a positive number.');
        this.maxEntries = maxEntries;
        this.ttlMs = ttlMs;
        this.now = typeof now === 'function' ? now : Date.now;
        this.entries = new Map();
    }

    get(key) {
        const entry = this.entries.get(key);
        if (!entry) return undefined;
        if (entry.expiresAt <= this.now()) {
            this.entries.delete(key);
            return undefined;
        }
        this.entries.delete(key);
        this.entries.set(key, entry);
        return entry.value;
    }

    set(key, value) {
        if (typeof key !== 'string' || !key) return;
        this.entries.delete(key);
        this.entries.set(key, { value, expiresAt: this.now() + this.ttlMs });
        while (this.entries.size > this.maxEntries) this.entries.delete(this.entries.keys().next().value);
    }

    clear() { this.entries.clear(); }
}

module.exports = { TtlCache };

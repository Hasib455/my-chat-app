'use strict';

class CallExpiryManager {
    constructor({
        callRegistry,
        timeoutMs = 30_000,
        onExpired = () => {},
        setTimeoutImpl = setTimeout,
        clearTimeoutImpl = clearTimeout
    } = {}) {
        if (!callRegistry || typeof callRegistry.expire !== 'function' ||
            !Number.isFinite(timeoutMs) || timeoutMs < 1 ||
            typeof onExpired !== 'function' ||
            typeof setTimeoutImpl !== 'function' ||
            typeof clearTimeoutImpl !== 'function') {
            throw new TypeError('A call registry, positive timeout, and timer callbacks are required.');
        }
        this.callRegistry = callRegistry;
        this.timeoutMs = timeoutMs;
        this.onExpired = onExpired;
        this.setTimeoutImpl = setTimeoutImpl;
        this.clearTimeoutImpl = clearTimeoutImpl;
        this.timers = new Map();
    }

    schedule(roomId, callerId, requestId) {
        if (typeof roomId !== 'string' || !roomId ||
            typeof callerId !== 'string' || !callerId ||
            typeof requestId !== 'string' || !requestId) return false;
        this.clear(roomId);
        const timer = this.setTimeoutImpl(() => {
            const expired = this.callRegistry.expire(roomId, callerId, requestId);
            if (this.timers.get(roomId) === timer) this.timers.delete(roomId);
            if (expired) this.onExpired(roomId, requestId, expired);
        }, this.timeoutMs);
        timer?.unref?.();
        this.timers.set(roomId, timer);
        return true;
    }

    clear(roomId) {
        if (!this.timers.has(roomId)) return false;
        const timer = this.timers.get(roomId);
        this.timers.delete(roomId);
        this.clearTimeoutImpl(timer);
        return true;
    }

    clearAll() {
        for (const roomId of [...this.timers.keys()]) this.clear(roomId);
    }
}

module.exports = { CallExpiryManager };

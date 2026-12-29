function allowRateLimitedEvent(state, key, intervalMs, now = Date.now()) {
    if (!state || typeof state !== 'object' || typeof key !== 'string' ||
        !Number.isFinite(intervalMs) || intervalMs < 0 || !Number.isFinite(now)) return false;
    const previous = state[key];
    if (Number.isFinite(previous) && now - previous < intervalMs) return false;
    state[key] = now;
    return true;
}

module.exports = { allowRateLimitedEvent, allowRateLimitedBurst };

function allowRateLimitedBurst(state, key, capacity, refillPerSecond, now = Date.now()) {
    if (!state || typeof state !== 'object' || typeof key !== 'string' ||
        !Number.isInteger(capacity) || capacity < 1 ||
        !Number.isFinite(refillPerSecond) || refillPerSecond <= 0 ||
        !Number.isFinite(now)) return false;

    const refillPerMs = refillPerSecond / 1000;
    const previous = state[key];
    const elapsed = previous && Number.isFinite(previous.updatedAt)
        ? Math.max(0, now - previous.updatedAt)
        : 0;
    const tokens = previous && Number.isFinite(previous.tokens)
        ? Math.min(capacity, previous.tokens + elapsed * refillPerMs)
        : capacity;
    if (tokens < 1) {
        state[key] = { tokens, updatedAt: now };
        return false;
    }
    state[key] = { tokens: tokens - 1, updatedAt: now };
    return true;
}

module.exports.allowRateLimitedBurst = allowRateLimitedBurst;

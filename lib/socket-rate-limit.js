function allowRateLimitedEvent(state, key, intervalMs, now = Date.now()) {
    if (!state || typeof state !== 'object' || typeof key !== 'string' ||
        !Number.isFinite(intervalMs) || intervalMs < 0 || !Number.isFinite(now)) return false;
    const previous = state[key];
    if (Number.isFinite(previous) && now - previous < intervalMs) return false;
    state[key] = now;
    return true;
}

module.exports = { allowRateLimitedEvent };

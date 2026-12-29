function createRateLimiter({ limit, windowMs, message = 'Too many requests. Please try again later.', keyGenerator } = {}) {
    if (!Number.isInteger(limit) || limit < 1 || !Number.isFinite(windowMs) || windowMs < 1) {
        throw new TypeError('A positive integer limit and positive windowMs are required.');
    }

    const buckets = new Map();
    let requestsSinceCleanup = 0;

    return function rateLimitMiddleware(req, res, next) {
        const now = Date.now();
        const key = typeof keyGenerator === 'function'
            ? String(keyGenerator(req))
            : String(req.ip || req.socket?.remoteAddress || 'unknown');
        let bucket = buckets.get(key);

        if (!bucket || bucket.resetAt <= now) {
            bucket = { count: 0, resetAt: now + windowMs };
            buckets.set(key, bucket);
        }

        if (bucket.count >= limit) {
            const retryAfterSeconds = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
            res.setHeader('Retry-After', String(retryAfterSeconds));
            return res.status(429).json({ error: message, retryAfterSeconds });
        }

        bucket.count += 1;
        requestsSinceCleanup += 1;
        if (requestsSinceCleanup >= 100) {
            requestsSinceCleanup = 0;
            for (const [entryKey, entry] of buckets) {
                if (entry.resetAt <= now) buckets.delete(entryKey);
            }
            // Bound memory if a large number of unique client addresses arrive.
            while (buckets.size > 10_000) buckets.delete(buckets.keys().next().value);
        }

        return next();
    };
}

module.exports = { createRateLimiter };

'use strict';

function createModerationSchemaGate({
    pool,
    schemaSql,
    retryDelayMs = 30_000,
    now = Date.now,
    onReady = () => {},
    onError = () => {}
} = {}) {
    if (!Number.isFinite(retryDelayMs) || retryDelayMs < 0 || typeof now !== 'function') {
        throw new TypeError('A non-negative retry delay and clock function are required.');
    }

    let ready = false;
    let inFlight = null;
    let retryAt = 0;

    async function ensureReady() {
        if (!pool || typeof pool.query !== 'function' || typeof schemaSql !== 'string' || !schemaSql) return false;
        if (ready) return true;
        if (inFlight) return inFlight;
        if (now() < retryAt) return false;

        inFlight = (async () => {
            try {
                await pool.query(schemaSql);
                ready = true;
                retryAt = 0;
                onReady();
                return true;
            } catch (error) {
                retryAt = now() + retryDelayMs;
                onError(error);
                return false;
            } finally {
                inFlight = null;
            }
        })();

        return inFlight;
    }

    return { ensureReady, isReady: () => ready };
}

module.exports = { createModerationSchemaGate };

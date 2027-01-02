'use strict';

function createSafeHttpErrorHandler({ logger = console } = {}) {
    return function safeHttpErrorHandler(error, _req, res, next) {
        if (res.headersSent) return next(error);

        if (error?.type === 'entity.too.large') {
            return res.status(413).json({ error: 'Request body is too large.' });
        }
        if (error?.type === 'entity.parse.failed') {
            return res.status(400).json({ error: 'Request body is invalid.' });
        }

        logger.error('Unhandled HTTP request error:', error?.message || 'Unknown error');
        return res.status(500).json({ error: 'The request could not be completed.' });
    };
}

module.exports = { createSafeHttpErrorHandler };

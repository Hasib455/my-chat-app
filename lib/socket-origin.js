'use strict';

function isAllowedSocketOrigin(origin, requestHost) {
    if (origin == null || origin === '') return true;
    if (typeof origin !== 'string' || typeof requestHost !== 'string' || !requestHost) return false;
    try {
        const parsed = new URL(origin);
        return (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
            parsed.host.toLowerCase() === requestHost.toLowerCase() &&
            !parsed.username && !parsed.password;
    } catch {
        return false;
    }
}

module.exports = { isAllowedSocketOrigin };

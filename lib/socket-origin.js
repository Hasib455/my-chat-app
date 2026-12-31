'use strict';

function isAllowedSocketOrigin(origin, requestHost, requestProtocol) {
    if (origin == null || origin === '') return true;
    if (typeof origin !== 'string' || typeof requestHost !== 'string' || !requestHost) return false;
    try {
        const parsed = new URL(origin);
        const expectedProtocol = typeof requestProtocol === 'string'
            ? requestProtocol.trim().toLowerCase().replace(/:$/, '') + ':'
            : null;
        return (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
            (!expectedProtocol || parsed.protocol === expectedProtocol) &&
            parsed.host.toLowerCase() === requestHost.toLowerCase() &&
            !parsed.username && !parsed.password;
    } catch {
        return false;
    }
}

module.exports = { isAllowedSocketOrigin };

(function (root) {
    'use strict';

    function createCallRequestId(cryptoSource = root.crypto) {
        if (!cryptoSource || typeof cryptoSource.getRandomValues !== 'function') {
            throw new Error('Secure random values are unavailable in this browser.');
        }
        const bytes = new Uint8Array(16);
        cryptoSource.getRandomValues(bytes);
        return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
    }

    function isValidCallRequestId(value) {
        return typeof value === 'string' && /^[a-f0-9]{32}$/i.test(value);
    }

    const api = { create: createCallRequestId, isValid: isValidCallRequestId };
    root.PromptlyCallRequestId = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);

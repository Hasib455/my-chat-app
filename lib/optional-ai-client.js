function createOptionalAiClient(apiKey, Client) {
    if (typeof apiKey !== 'string' || !apiKey.trim()) return null;
    if (typeof Client !== 'function') throw new TypeError('An AI client constructor is required.');
    return new Client({ apiKey: apiKey.trim() });
}

module.exports = { createOptionalAiClient };

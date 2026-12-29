const MAX_AI_RESPONSE_LENGTH = 4_000;

function normalizeAiResponse(value, maxLength = MAX_AI_RESPONSE_LENGTH) {
    if (typeof value !== 'string' || !Number.isInteger(maxLength) || maxLength < 1) return '';
    return value.trim().slice(0, maxLength);
}

module.exports = { MAX_AI_RESPONSE_LENGTH, normalizeAiResponse };

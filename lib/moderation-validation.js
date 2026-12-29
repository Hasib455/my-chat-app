const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function hasReportedRoom(socketData, roomId) {
    return Boolean(socketData && typeof roomId === 'string' &&
        socketData.reportSubmittedRoom === roomId);
}

function isValidReportId(value) {
    return typeof value === 'string' && UUID_PATTERN.test(value);
}

const REPORT_IMAGE_PATTERN = /^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/]+={0,2}$/i;

function buildReportImages(entries, limit = 3, maxDataUrlLength = 1_000_000) {
    if (!Array.isArray(entries) || !Number.isInteger(limit) || limit < 1 ||
        !Number.isInteger(maxDataUrlLength) || maxDataUrlLength < 1) return [];
    return entries.slice(-limit)
        .filter((entry) => entry && typeof entry.dataUrl === 'string' &&
            entry.dataUrl.length <= maxDataUrlLength && REPORT_IMAGE_PATTERN.test(entry.dataUrl))
        .map((entry) => ({
            sender: String(entry.sender || 'Stranger').slice(0, 32),
            dataUrl: entry.dataUrl,
            createdAt: typeof entry.createdAt === 'string' ? entry.createdAt : new Date().toISOString()
        }));
}

function buildReportTranscript(entries, limit = 24, maxMessageLength = 1500) {
    if (!Array.isArray(entries) || !Number.isInteger(limit) || limit < 1 ||
        !Number.isInteger(maxMessageLength) || maxMessageLength < 1) return [];
    return entries.slice(-limit)
        .filter((entry) => entry && typeof entry.text === 'string' &&
            (entry.type === undefined || entry.type === 'text'))
        .map((entry) => ({
            sender: String(entry.sender || 'Stranger').slice(0, 32),
            text: entry.text.slice(0, maxMessageLength),
            createdAt: typeof entry.createdAt === 'string' ? entry.createdAt : new Date().toISOString()
        }));
}

module.exports = { hasReportedRoom, isValidReportId, buildReportTranscript, buildReportImages };

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function hasReportedRoom(socketData, roomId) {
    return Boolean(socketData && typeof roomId === 'string' &&
        socketData.reportSubmittedRoom === roomId);
}

function isValidReportId(value) {
    return typeof value === 'string' && UUID_PATTERN.test(value);
}

module.exports = { hasReportedRoom, isValidReportId };

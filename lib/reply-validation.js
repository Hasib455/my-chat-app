'use strict';

/**
 * Resolve a reply preview only from a message recorded by this room's server.
 * Client-provided sender/text are deliberately ignored.
 */
function buildVerifiedReply(replyCandidate, messageDetails) {
    if (!replyCandidate || typeof replyCandidate !== 'object' ||
        typeof replyCandidate.id !== 'string' || !(messageDetails instanceof Map)) {
        return null;
    }
    const original = messageDetails.get(replyCandidate.id);
    if (!original || typeof original.sender !== 'string' || typeof original.text !== 'string') {
        return null;
    }
    return {
        id: replyCandidate.id,
        sender: original.sender.slice(0, 40),
        text: original.text.slice(0, 180)
    };
}

module.exports = { buildVerifiedReply };

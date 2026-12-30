'use strict';

/**
 * Resolve a reply preview only from a message recorded by this room's server.
 * Client-provided sender/text are deliberately ignored.
 */
function buildVerifiedReply(replyCandidate, messageDetails) {
    if (!replyCandidate || typeof replyCandidate !== 'object' || Array.isArray(replyCandidate) ||
        typeof replyCandidate.id !== 'string' || replyCandidate.id.length > 80 ||
        !(messageDetails instanceof Map)) {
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

/** Store a bounded, server-authored preview for every supported message type. */
function recordRoomMessageDetails(messageDetails, message, sender, text) {
    if (!(messageDetails instanceof Map) || !message || typeof message.id !== 'string' ||
        message.id.length > 80 || typeof sender !== 'string' || typeof text !== 'string') {
        return false;
    }
    messageDetails.set(message.id, {
        sender: sender.slice(0, 40),
        text: text.slice(0, 4000)
    });
    while (messageDetails.size > 200) {
        messageDetails.delete(messageDetails.keys().next().value);
    }
    return true;
}

module.exports = { buildVerifiedReply, recordRoomMessageDetails };

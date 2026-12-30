'use strict';

function leaveRoomParticipants({ roomId, clients, rooms, sockets }) {
    if (typeof roomId !== 'string' || !roomId || !clients || !rooms || !sockets) return;

    // Socket.IO's room Set is mutated as sockets leave, so iterate a snapshot.
    for (const clientId of [...clients]) {
        delete rooms[clientId];
        sockets.get(clientId)?.leave(roomId);
    }
}

module.exports = { leaveRoomParticipants };

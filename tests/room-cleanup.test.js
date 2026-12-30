'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { leaveRoomParticipants } = require('../lib/room-cleanup');

test('room cleanup removes every participant mapping and live Socket.IO membership', () => {
    const rooms = { alice: 'room-a', bob: 'room-a', carol: 'room-b' };
    const memberships = new Map([
        ['alice', new Set(['room-a'])],
        ['bob', new Set(['room-a'])],
        ['carol', new Set(['room-b'])]
    ]);
    // This is the same Set Socket.IO exposes for the room. socket.leave()
    // mutates it while leaveRoomParticipants is iterating over its snapshot.
    const clients = new Set(['alice', 'bob']);
    const sockets = new Map([...memberships].map(([id, joined]) => [
        id,
        { leave(roomId) {
            joined.delete(roomId);
            if (roomId === 'room-a') clients.delete(id);
        } }
    ]));

    leaveRoomParticipants({ roomId: 'room-a', clients, rooms, sockets });

    assert.deepEqual(rooms, { carol: 'room-b' });
    assert.deepEqual([...clients], []);
    assert.deepEqual([...memberships.get('alice')], []);
    assert.deepEqual([...memberships.get('bob')], []);
    assert.deepEqual([...memberships.get('carol')], ['room-b']);
});

test('room cleanup safely handles a room with no connected participants', () => {
    const rooms = {};
    const sockets = new Map();
    assert.doesNotThrow(() => leaveRoomParticipants({
        roomId: 'room-a',
        clients: undefined,
        rooms,
        sockets
    }));
});

test('all room-ending paths use the shared participant cleanup', () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

    assert.match(server, /require\('\.\/lib\/room-cleanup'\)/);
    assert.equal((server.match(/leaveRoomParticipants\(/g) || []).length, 3);
});

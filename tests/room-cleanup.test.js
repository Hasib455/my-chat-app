'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { leaveRoomParticipants } = require('../lib/room-cleanup');

test('room cleanup removes every participant mapping and Socket.IO membership', () => {
    const rooms = { alice: 'room-a', bob: 'room-a', carol: 'room-b' };
    const memberships = new Map([
        ['alice', new Set(['room-a'])],
        ['bob', new Set(['room-a'])],
        ['carol', new Set(['room-b'])]
    ]);
    const sockets = new Map([...memberships].map(([id, joined]) => [
        id,
        { leave(roomId) { joined.delete(roomId); } }
    ]));

    leaveRoomParticipants({
        roomId: 'room-a',
        clients: new Set(['alice', 'bob']),
        rooms,
        sockets
    });

    assert.deepEqual(rooms, { carol: 'room-b' });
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

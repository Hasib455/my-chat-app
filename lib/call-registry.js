class CallRegistry {
    constructor(requestTimeoutMs = 30_000) {
        this.requestTimeoutMs = requestTimeoutMs;
        this.calls = new Map();
    }

    request(roomId, callerId, requestId, now = Date.now()) {
        if (typeof roomId !== 'string' || !roomId ||
            typeof callerId !== 'string' || !callerId ||
            typeof requestId !== 'string' || !requestId) {
            return { ok: false, reason: 'invalid' };
        }
        const current = this.get(roomId, now);
        if (current) return { ok: false, reason: 'busy' };
        const call = {
            roomId,
            callerId,
            requestId,
            status: 'ringing',
            expiresAt: now + this.requestTimeoutMs
        };
        this.calls.set(roomId, call);
        return { ok: true, call };
    }

    get(roomId, now = Date.now()) {
        const call = this.calls.get(roomId);
        if (!call) return null;
        if (call.status === 'ringing' && call.expiresAt <= now) {
            this.calls.delete(roomId);
            return null;
        }
        return call;
    }

    expireIfDue(roomId, now = Date.now()) {
        const call = this.calls.get(roomId);
        if (!call || call.status !== 'ringing' || call.expiresAt > now) return null;
        this.calls.delete(roomId);
        return call;
    }

    respond(roomId, responderId, requestId, accepted, now = Date.now()) {
        const call = this.get(roomId, now);
        if (!call || call.requestId !== requestId || call.callerId === responderId ||
            call.status !== 'ringing' || typeof accepted !== 'boolean') {
            return { ok: false, reason: 'expired' };
        }
        if (!accepted) {
            this.calls.delete(roomId);
            return { ok: true, accepted: false, callerId: call.callerId };
        }
        call.status = 'accepted';
        call.responderId = responderId;
        call.expiresAt = 0;
        return { ok: true, accepted: true, callerId: call.callerId };
    }

    cancel(roomId, callerId, requestId) {
        const call = this.calls.get(roomId);
        if (!call || call.callerId !== callerId || call.requestId !== requestId) return null;
        this.calls.delete(roomId);
        return call;
    }

    expire(roomId, callerId, requestId) {
        const call = this.calls.get(roomId);
        if (!call || call.status !== 'ringing' ||
            call.callerId !== callerId || call.requestId !== requestId) return null;
        this.calls.delete(roomId);
        return call;
    }

    end(roomId) {
        const call = this.calls.get(roomId) || null;
        this.calls.delete(roomId);
        return call;
    }

    clearForSocket(socketId) {
        const removed = [];
        for (const [roomId, call] of this.calls) {
            if (call.callerId === socketId || call.responderId === socketId) {
                this.calls.delete(roomId);
                removed.push({ roomId, call });
            }
        }
        return removed;
    }

    clearRoom(roomId) {
        return this.end(roomId);
    }
}

module.exports = { CallRegistry };

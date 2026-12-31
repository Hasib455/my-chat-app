(function (root) {
    'use strict';

    class RtcSignalQueue {
        constructor() {
            this.connection = null;
            this.pending = [];
            this.applySignal = null;
            this.chain = Promise.resolve();
            this.onError = null;
            this.localDescriptionSignaled = false;
            this.pendingLocalCandidates = [];
            this.generation = 0;
        }

        setApplySignal(handler) {
            this.applySignal = handler;
        }

        attach(connection) {
            this.connection = connection;
            const pending = this.pending.splice(0);
            pending.forEach((signal) => this.receive(signal));
        }

        isCurrent(connection, generation) {
            return generation === this.generation && connection === this.connection;
        }

        receive(signal) {
            if (!this.connection || typeof this.applySignal !== 'function') {
                if (this.pending.length >= 64) this.pending.shift();
                this.pending.push(signal);
                return this.chain;
            }

            const connection = this.connection;
            const generation = this.generation;
            this.chain = this.chain
                .then(() => {
                    if (!this.isCurrent(connection, generation)) return;
                    return this.applySignal(signal, connection, generation);
                })
                .catch((error) => {
                    if (this.isCurrent(connection, generation) && typeof this.onError === 'function') {
                        this.onError(error);
                    }
                });
            return this.chain;
        }

        sendLocalCandidate(candidate, send) {
            if (!this.localDescriptionSignaled) {
                if (this.pendingLocalCandidates.length >= 64) this.pendingLocalCandidates.shift();
                this.pendingLocalCandidates.push(candidate);
                return;
            }
            send({ candidate });
        }

        signalLocalDescription(description, send) {
            send({ sdp: description });
            this.localDescriptionSignaled = true;
            const pending = this.pendingLocalCandidates.splice(0);
            pending.forEach((candidate) => send({ candidate }));
        }

        reset() {
            this.generation += 1;
            this.connection = null;
            this.pending = [];
            this.pendingLocalCandidates = [];
            this.localDescriptionSignaled = false;
            this.chain = Promise.resolve();
        }
    }

    root.PromptlyRtcSignalQueue = RtcSignalQueue;
    if (typeof module !== 'undefined' && module.exports) module.exports = RtcSignalQueue;
})(typeof window !== 'undefined' ? window : globalThis);

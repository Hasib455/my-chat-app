(function (root) {
    'use strict';

    class RtcSignalQueue {
        constructor() {
            this.connection = null;
            this.pending = [];
            this.applySignal = null;
            this.chain = Promise.resolve();
            this.onError = null;
        }

        setApplySignal(handler) {
            this.applySignal = handler;
        }

        attach(connection) {
            this.connection = connection;
            const pending = this.pending.splice(0);
            pending.forEach((signal) => this.receive(signal));
        }

        receive(signal) {
            if (!this.connection || typeof this.applySignal !== 'function') {
                if (this.pending.length >= 64) this.pending.shift();
                this.pending.push(signal);
                return this.chain;
            }

            const connection = this.connection;
            this.chain = this.chain
                .then(() => this.applySignal(signal, connection))
                .catch((error) => {
                    if (typeof this.onError === 'function') this.onError(error);
                });
            return this.chain;
        }

        reset() {
            this.connection = null;
            this.pending = [];
            this.chain = Promise.resolve();
        }
    }

    root.PromptlyRtcSignalQueue = RtcSignalQueue;
    if (typeof module !== 'undefined' && module.exports) module.exports = RtcSignalQueue;
})(typeof window !== 'undefined' ? window : globalThis);

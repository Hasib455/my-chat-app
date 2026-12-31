(function (root) {
    'use strict';

    class CallResponseGate {
        constructor() {
            this.requestId = null;
            this.pendingResponse = null;
        }

        begin() {
            this.requestId = null;
            this.pendingResponse = null;
        }

        setRequestId(requestId) {
            if (typeof requestId !== 'string' || !requestId) return null;
            this.requestId = requestId;
            if (this.pendingResponse?.requestId !== requestId) {
                this.pendingResponse = null;
                return null;
            }
            const response = this.pendingResponse;
            this.pendingResponse = null;
            return response;
        }

        receive(response) {
            if (!response || typeof response !== 'object' ||
                typeof response.requestId !== 'string' || !response.requestId ||
                typeof response.accepted !== 'boolean') return null;
            if (!this.requestId) {
                this.pendingResponse = response;
                return null;
            }
            return response.requestId === this.requestId ? response : null;
        }

        reset() {
            this.begin();
        }
    }

    root.PromptlyCallResponseGate = CallResponseGate;
    if (typeof module !== 'undefined' && module.exports) module.exports = CallResponseGate;
})(typeof window !== 'undefined' ? window : globalThis);

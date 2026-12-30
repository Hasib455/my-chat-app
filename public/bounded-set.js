(function (root) {
    'use strict';

    class BoundedSet extends Set {
        constructor(limit = 200) {
            super();
            this.limit = Number.isSafeInteger(limit) && limit > 0 ? limit : 200;
        }

        add(value) {
            if (this.has(value)) return this;
            super.add(value);
            while (this.size > this.limit) {
                this.delete(this.values().next().value);
            }
            return this;
        }
    }

    root.PromptlyBoundedSet = BoundedSet;
    if (typeof module !== 'undefined' && module.exports) module.exports = BoundedSet;
})(typeof window !== 'undefined' ? window : globalThis);

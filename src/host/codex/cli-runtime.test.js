'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { formatCodexModelName } = require('./cli-runtime');

test('Codex GPT display names use a space before the tier', () => {
    for (const tier of ['Astra', 'Sol', 'Terra', 'Luna']) {
        assert.equal(formatCodexModelName(`GPT-6.1-${tier}`), `GPT-6.1 ${tier}`);
        assert.equal(formatCodexModelName(`GPT-6.1 ${tier}`), `GPT-6.1 ${tier}`);
    }
    assert.equal(formatCodexModelName('GPT-6.3-Astra'), 'GPT-6.3 Astra');
    assert.equal(formatCodexModelName('Other-model'), 'Other-model');
});

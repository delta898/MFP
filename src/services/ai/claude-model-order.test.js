'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { sortClaudeModels } = require('./claude-model-order');

test('sorts default first, versions descending, then Claude families', () => {
    const codes = ['claude-haiku-5-5', 'claude-opus-5-5', 'claude-sonnet-5-6',
        'claude-fable-5-2', 'default', 'claude-fable-5-5', 'claude-sonnet-5-5', 'claude-opus-4-8'];
    const models = codes.map((code) => ({ code }));
    assert.deepEqual(sortClaudeModels(models).map((m) => m.code), [
        'default', 'claude-sonnet-5-6', 'claude-fable-5-5', 'claude-opus-5-5',
        'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-fable-5-2', 'claude-opus-4-8'
    ]);
    assert.equal(models[0].code, codes[0]);
});

test('handles display versions, numeric versions, aliases and dated IDs', () => {
    const models = [
        { code: 'sonnet', name: 'Sonnet' },
        { code: 'claude-opus-5-9-20260101' },
        { code: 'x', name: 'Claude Fable 5.10' },
        { code: 'default', name: 'Default (recommended)' }
    ];
    assert.deepEqual(sortClaudeModels(models).map((m) => m.code), ['default', 'x', 'claude-opus-5-9-20260101', 'sonnet']);
});

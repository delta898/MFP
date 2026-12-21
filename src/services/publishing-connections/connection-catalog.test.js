'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
    normalizeConnectionCatalog,
    resolveConnection
} = require('./connection-catalog');

test('normalizes a catalog and keeps exactly one active default', () => {
    const catalog = normalizeConnectionCatalog({
        defaultConnectionId: 'missing',
        connections: [
            { id: 'naver-one', userId: 'login-one', blogId: 'blog-one', isDefault: true },
            { id: 'naver-two', userId: 'login-two', blogId: 'blog-two', isDefault: true },
            { id: 'naver-one', userId: 'duplicate', blogId: 'duplicate' },
            { id: 'bad id', userId: 'ignored', blogId: 'ignored' }
        ]
    });
    assert.deepEqual(catalog.connections.map(({ id, isDefault }) => [id, isDefault]), [
        ['naver-one', true], ['naver-two', false]
    ]);
    assert.equal(catalog.defaultConnectionId, 'naver-one');
});

test('resolves a requested connection or the default and rejects paused connections', () => {
    const catalog = normalizeConnectionCatalog({
        defaultConnectionId: 'naver-one',
        connections: [
            { id: 'naver-one', userId: 'login-one', blogId: 'blog-one' },
            { id: 'naver-two', userId: 'login-two', blogId: 'blog-two', active: false }
        ]
    });
    assert.equal(resolveConnection(catalog).id, 'naver-one');
    assert.equal(resolveConnection(catalog, 'naver-one').blogId, 'blog-one');
    assert.throws(() => resolveConnection(catalog, 'naver-two'), { code: 'PUBLISH_CONNECTION_PAUSED' });
    assert.throws(() => resolveConnection(catalog, 'missing'), { code: 'PUBLISH_CONNECTION_NOT_FOUND' });
});

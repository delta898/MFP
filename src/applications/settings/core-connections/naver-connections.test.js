'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createSettingsCoreConnectionsApplication } = require('./application');

function createHarness({ limit = 3, document = { platforms: { naver: { user_id: 'legacy-user' } } } } = {}) {
    let saved = structuredClone(document);
    const config = { NAVER_ID: 'legacy-user' };
    const app = createSettingsCoreConnectionsApplication({
        config,
        configRepository: {
            resolvePath: () => '/tmp/config.json',
            read: () => ({ path: '/tmp/config.json', document: structuredClone(saved) }),
            write(_path, value) { saved = structuredClone(value); }
        },
        buildMajorSettings: () => ({ fields: {} }),
        getNaverConnectionLimit: () => limit
    });
    return { app, config, getDocument: () => saved };
}

test('Naver connection settings expose legacy connection without rewriting config', async () => {
    const { app, getDocument } = createHarness();
    const result = await app.getNaverConnectionSettings();
    assert.equal(result.connectionLimit, 3);
    assert.equal(result.connections.length, 1);
    assert.equal(result.connections[0].legacy, true);
    assert.equal(result.connections[0].userId, 'legacy-user');
    assert.equal(getDocument().platforms.naver.connections, undefined);
});

test('Naver connection settings reject over-limit active accounts and preserve config', async () => {
    const { app, getDocument } = createHarness({ limit: 1 });
    await assert.rejects(app.saveNaverConnectionSettings({ connections: [
        { id: 'naver-one', userId: 'one', blogId: 'one', active: true },
        { id: 'naver-two', userId: 'two', blogId: 'two', active: true }
    ] }), { code: 'NAVER_CONNECTION_LIMIT_EXCEEDED' });
    assert.equal(getDocument().platforms.naver.connections, undefined);
});

test('Naver connection settings retain paused records and sync the default legacy projection', async () => {
    const { app, config, getDocument } = createHarness({ limit: 2 });
    const result = await app.saveNaverConnectionSettings({
        defaultConnectionId: 'naver-two',
        connections: [
            { id: 'naver-one', userId: 'one', blogId: 'one', active: false },
            { id: 'naver-two', userId: 'two', blogId: 'two', active: true }
        ]
    });
    assert.equal(result.connections.length, 2);
    assert.equal(result.connections[0].active, false);
    assert.equal(getDocument().platforms.naver.default_connection_id, 'naver-two');
    assert.equal(getDocument().platforms.naver.user_id, 'two');
    assert.equal(config.NAVER_ID, 'two');
});

test('Naver connection identifiers cannot be changed through settings save while label stays editable', async () => {
    const { app } = createHarness({ limit: 2, document: { platforms: { naver: { connections: [
        { id: 'naver-one', provider: 'naver', userId: 'login-one', blogId: 'blog-one', label: 'Old label', active: true }
    ], default_connection_id: 'naver-one' } } } });
    const result = await app.saveNaverConnectionSettings({ defaultConnectionId: 'naver-one', connections: [
        { id: 'naver-one', userId: 'login-changed', blogId: 'blog-changed', label: 'New label', active: true }
    ] });
    assert.equal(result.connections[0].userId, 'login-one');
    assert.equal(result.connections[0].blogId, 'blog-one');
    assert.equal(result.connections[0].label, 'New label');
});

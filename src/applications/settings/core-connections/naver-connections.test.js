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

test('Naver downgrade pauses excess connections without changing saved records', async () => {
    const { app, getDocument } = createHarness({ limit: 1, document: { platforms: { naver: { connections: [
        { id: 'naver-two', userId: 'two', blogId: 'two', active: true },
        { id: 'naver-one', userId: 'one', blogId: 'one', active: true }
    ], default_connection_id: 'naver-one' } } } });
    const result = await app.getNaverConnectionSettings();
    assert.deepEqual(result.connections.map(({ id, active }) => [id, active]), [['naver-two', false], ['naver-one', true]]);
    assert.equal(result.connections[0].limitPaused, true);
    assert.equal(getDocument().platforms.naver.connections[0].active, true);
    await assert.rejects(app.saveNaverConnectionSettings({ connections: [
        { id: 'naver-one', active: true }, { id: 'naver-two', active: true }
    ] }), { code: 'NAVER_CONNECTION_LIMIT_EXCEEDED' });
});

test('Saving a downgraded catalog preserves automatically paused preferences', async () => {
    const { app, getDocument } = createHarness({ limit: 1, document: { platforms: { naver: { connections: [
        { id: 'naver-one', userId: 'one', blogId: 'one', active: true },
        { id: 'naver-two', userId: 'two', blogId: 'two', active: true }
    ], default_connection_id: 'naver-one' } } } });
    const settings = await app.getNaverConnectionSettings();
    const saved = await app.saveNaverConnectionSettings(settings);
    assert.equal(saved.connections[1].limitPaused, true);
    assert.equal(getDocument().platforms.naver.connections[1].active, true);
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

function createWordPressHarness(options = {}) {
    const limit = options.limit ?? 3;
    const document = options.document || { platforms: { wordpress: {
        url: 'https://old.example/', user_id: 'editor', app_password: 'legacy-secret'
    } } };
    const getWordPressVerification = options.getWordPressVerification || (() => null);
    let saved = structuredClone(document);
    const config = { WORDPRESS_URL: 'https://old.example/', WORDPRESS_USER_ID: 'editor', WORDPRESS_APP_PASSWORD: 'legacy-secret' };
    const app = createSettingsCoreConnectionsApplication({
        config,
        configRepository: {
            resolvePath: () => '/tmp/config.json',
            read: () => ({ path: '/tmp/config.json', document: structuredClone(saved) }),
            write(_path, value) { saved = structuredClone(value); }
        },
        buildMajorSettings: () => ({ fields: {} }),
        getWordPressConnectionLimit: () => limit,
        getWordPressVerification
    });
    return { app, config, getDocument: () => saved };
}

test('WordPress connection settings expose legacy metadata without its application password', async () => {
    const { app, getDocument } = createWordPressHarness();
    const result = await app.getWordPressConnectionSettings();
    assert.equal(result.connections.length, 1);
    assert.equal(result.connections[0].legacy, true);
    assert.equal(result.connections[0].siteUrl, 'https://old.example/');
    assert.equal(Object.hasOwn(result.connections[0], 'appPassword'), false);
    assert.equal(getDocument().platforms.wordpress.connections, undefined);
});

test('WordPress connection settings restore persisted verification metadata without exposing credentials', async () => {
    const { app } = createWordPressHarness({
        getWordPressVerification(credentials) {
            assert.deepEqual(credentials, { url: 'https://old.example/', userId: 'editor', appPassword: 'legacy-secret' });
            return { status: 'connected', connected: true, message: '연동 성공: editor', checked_at: '2026-12-23T00:00:00.000Z' };
        }
    });
    const result = await app.getWordPressConnectionSettings();
    assert.equal(result.connections[0].verificationState, 'success');
    assert.equal(result.connections[0].verificationMessage, '연동 성공: editor');
    assert.equal(Object.hasOwn(result.connections[0], 'appPassword'), false);
});

test('WordPress connection save stores secrets in host config and returns only safe metadata', async () => {
    const { app, config, getDocument } = createWordPressHarness();
    const result = await app.saveWordPressConnectionSettings({ connections: [
        { id: 'wordpress-legacy', label: 'Old blog', active: true, isDefault: true }
    ] });
    assert.equal(result.connections[0].label, 'Old blog');
    assert.equal(Object.hasOwn(result.connections[0], 'appPassword'), false);
    assert.equal(getDocument().platforms.wordpress.connections[0].app_password, 'legacy-secret');
    assert.equal(config.WORDPRESS_APP_PASSWORD, 'legacy-secret');
});

test('WordPress connection save validates limits and preserves site identity while allowing user ID and label edits', async () => {
    const { app, getDocument } = createWordPressHarness({ limit: 1 });
    await assert.rejects(app.saveWordPressConnectionSettings({ connections: [
        { id: 'wordpress-one', siteUrl: 'https://one.example', userId: 'one', appPassword: 'secret-one' },
        { id: 'wordpress-two', siteUrl: 'https://two.example', userId: 'two', appPassword: 'secret-two' }
    ] }), { code: 'WORDPRESS_CONNECTION_LIMIT_EXCEEDED' });
    assert.equal(getDocument().platforms.wordpress.connections, undefined);
    const result = await app.saveWordPressConnectionSettings({ connections: [
        { id: 'wordpress-legacy', siteUrl: 'https://changed.example', userId: 'other', label: 'Renamed', active: true }
    ] });
    assert.equal(result.connections[0].siteUrl, 'https://old.example/');
    assert.equal(result.connections[0].userId, 'other');
    assert.equal(result.connections[0].label, 'Renamed');
});

test('WordPress downgrade pauses excess connections without deleting credentials', async () => {
    const { app, getDocument } = createWordPressHarness({ limit: 1, document: { platforms: { wordpress: { connections: [
        { id: 'wordpress-one', siteUrl: 'https://one.example', userId: 'one', active: true, app_password: 'one-secret' },
        { id: 'wordpress-two', siteUrl: 'https://two.example', userId: 'two', active: true, app_password: 'two-secret' }
    ], default_connection_id: 'wordpress-two' } } } });
    const result = await app.getWordPressConnectionSettings();
    assert.deepEqual(result.connections.map(({ id, active }) => [id, active]), [['wordpress-one', false], ['wordpress-two', true]]);
    assert.equal(getDocument().platforms.wordpress.connections[0].app_password, 'one-secret');
    await assert.rejects(app.saveWordPressConnectionSettings({ connections: [
        { id: 'wordpress-one', active: true }, { id: 'wordpress-two', active: true }
    ] }), { code: 'WORDPRESS_CONNECTION_LIMIT_EXCEEDED' });
});


test('Naver catalog reads saved accounts without waiting for the license service', () => {
    const { app } = createHarness({ limit: new Promise(() => {}) });
    const catalog = app.getNaverConnectionCatalog();
    assert.equal(catalog.connections[0].userId, 'legacy-user');
    assert.equal(catalog.defaultConnectionId, catalog.connections[0].id);
    assert.equal(catalog.connectionLimit, undefined);
});

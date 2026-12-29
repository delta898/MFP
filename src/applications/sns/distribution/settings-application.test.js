const test = require('node:test');
const assert = require('node:assert/strict');
const { createSnsDistributionSettingsApplication } = require('./settings-application');

function createHarness(initial = {}) {
    let document = structuredClone(initial);
    const config = {
        SNS_PUBLISH_ENABLED: false,
        SNS_SOURCE_BLOGS: ['naver'],
        platforms: {
            naver: { connections: [
                { id: 'naver-a', blogId: 'amadejjs', userId: 'amadejjs', active: true, isDefault: true },
                { id: 'naver-b', blogId: 'donijoa0307', userId: 'donijoa0307', active: true, isDefault: false }
            ] },
            wordpress: { connections: [
                { id: 'wordpress-a', siteUrl: 'https://blog.gongzza.com', userId: 'writer', active: true, isDefault: true },
                { id: 'wordpress-b', siteUrl: 'https://mix.noworrybehappy.com', userId: 'writer', active: true, isDefault: false }
            ] }
        },
        ...initial.config
    };
    const configRepository = {
        read() { return { path: '/tmp/settings.json', document: structuredClone(document) }; },
        write(_path, next) { document = structuredClone(next); }
    };
    const app = createSnsDistributionSettingsApplication({ config, configRepository });
    return { app, config, read: () => structuredClone(document) };
}

test('SNS settings expose individual source connections with safe display fields', () => {
    const { app } = createHarness();
    const fields = app.getSettings().fields;
    assert.deepEqual(fields.SNS_SOURCE_CONNECTION_IDS, ['naver-a']);
    assert.deepEqual(fields.SNS_AVAILABLE_SOURCE_CONNECTIONS.map(({ id, label }) => [id, label]), [
        ['naver-a', 'amadejjs'], ['naver-b', 'donijoa0307'],
        ['wordpress-a', 'blog.gongzza.com'], ['wordpress-b', 'mix.noworrybehappy.com']
    ]);
    assert.equal('url' in fields.SNS_AVAILABLE_SOURCE_CONNECTIONS[2], false);
});

test('SNS settings save connection IDs and keep provider projection for compatibility', async () => {
    const { app, config, read } = createHarness();
    await app.save({ values: {
        SNS_PUBLISH_ENABLED: false,
        SNS_SOURCE_CONNECTION_IDS: ['naver-a', 'naver-b', 'wordpress-b'],
        BUFFER_CHANNELS: []
    } });
    const social = read().automation.publish.social;
    assert.deepEqual(social.source_connection_ids, ['naver-a', 'naver-b', 'wordpress-b']);
    assert.deepEqual(social.source_blogs, ['naver', 'wordpress']);
    assert.deepEqual(config.SNS_SOURCE_CONNECTION_IDS, ['naver-a', 'naver-b', 'wordpress-b']);
});

test('SNS settings preserve a missing selected connection so the user can remove it explicitly', () => {
    const { app } = createHarness({ config: { SNS_SOURCE_CONNECTION_IDS: ['removed-blog-id'] } });
    const fields = app.getSettings().fields;
    assert.deepEqual(fields.SNS_SOURCE_CONNECTION_IDS, ['removed-blog-id']);
    assert.equal(fields.SNS_AVAILABLE_SOURCE_CONNECTIONS.at(-1).unavailable, true);
    assert.equal(fields.SNS_AVAILABLE_SOURCE_CONNECTIONS.at(-1).label, 'removed-blog-id');
});


'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createBlogBetaRuntimeComposition } = require('./blog-beta-runtime');

test('Blog Beta composition wires AI Gateway, WordPress publisher, and Blog Publishing Application', () => {
    const registrations = [];
    const corePluginRuntime = {
        ensurePlugins(ids, dependencies) {
            registrations.push({ ids, dependencies });
            return { executeOperation: async () => ({}) };
        }
    };
    const config = {
        TEXT_MODEL_CONFIG: { provider: 'direct', code: 'local-text', base_url: 'http://127.0.0.1:1234/v1' },
        CHAT_MODEL_CONFIG: { provider: 'direct', code: 'local-chat', base_url: 'http://127.0.0.1:1234/v1' },
        IMAGE_MODEL_CONFIG: { provider: 'google', code: 'image-model' },
        AI_MODEL_PROFILES: { text: { direct: {
            provider: 'direct', code: 'saved-text', name: 'Saved Local Text', base_url: 'http://127.0.0.1:1234/v1', api_key: 'secret'
        } }, image: { 'google-antigravity': {
            provider: 'google-antigravity', code: 'image-generator', name: 'FLUX 3'
        } } }, WORDPRESS_URL: 'https://site.test',
        WORDPRESS_USER_ID: 'publisher', WORDPRESS_APP_PASSWORD: 'app-password'
    };
    const composition = createBlogBetaRuntimeComposition({
        corePluginRuntime,
        antigravityRuntime: { getCachedModels: (kind) => kind === 'image' ? [{
            provider: 'google-antigravity', code: 'image-generator',
            name: 'Antigravity 이미지 생성 에이전트', transport: 'antigravity_cli'
        }] : [] },
        CONFIG: config,
        getAiModelCatalog: () => ({ text: [], image: [] }),
        getGatewaySupport: () => ({ routes: [
            { kind: 'text', provider: 'direct', transport: 'openai_chat_completions', modelIds: null }
        ] }),
        imageOptimizationService: { async optimizeBuffer(bytes) { return { buffer: bytes, optimized: false }; } },
        BrowserLauncher: {},
        AuthSession: {},
        naverPublisherDependencies: {
            getSettings: () => ({ writeUrl: 'https://blog.naver.com/writer/postwrite', headless: true }),
            async createAuthenticatedNaverSession() { throw new Error('not executed in composition test'); }
        },
        Logger: { info() {} }
    });

    assert.equal(composition.corePluginRuntime, corePluginRuntime);
    assert.equal(typeof composition.blogWritingSystem.application.generateText, 'function');
    assert.equal(typeof composition.blogWritingSystem.application.generateChatText, 'function');
    assert.equal(typeof composition.shoppingGenerationApplication.generateText, 'function');
    assert.equal(typeof composition.blogPostingApplication.preparePost, 'function');
    assert.equal(typeof composition.blogPublishingApplication.publishWordPressPlugin, 'function');
    assert.equal(typeof composition.blogPublishingApplication.publishWordPressManuscript, 'function');
    assert.deepEqual(registrations.map(({ ids }) => ids), [['ai-gateway'], ['wordpress-publisher'], ['naver-publisher']]);
    assert.equal(typeof registrations[0].dependencies['ai-gateway'].getProviderProfile, 'function');
    assert.equal(registrations[0].dependencies['ai-gateway'].getProviderProfile({ kind: 'text', provider: 'direct' }).code, 'saved-text');
    assert.equal(typeof registrations[1].dependencies['wordpress-publisher'].getCredentials, 'function');
    assert.equal(typeof composition.naverPublishingSystem.publisher.publish, 'function');
    assert.equal(typeof registrations[2].dependencies['naver-publisher'].getSettings, 'function');
    assert.equal(typeof registrations[2].dependencies['naver-publisher'].createAuthenticatedNaverSession, 'function');
    assert.deepEqual(composition.aiGenerationSystem.service.getSupportedModels('text').map(({ provider, code }) => ({ provider, code })), [
        { provider: 'direct', code: 'saved-text' },
        { provider: 'direct', code: 'local-text' },
        { provider: 'direct', code: 'local-chat' }
    ]);
    assert.equal(JSON.stringify(composition.aiGenerationSystem.service.getSupportedModels('text')).includes('secret'), false);
    assert.equal(composition.aiGenerationSystem.service.getSupportedModels('image')
        .find((model) => model.provider === 'google-antigravity' && model.code === 'image-generator')?.name,
    'Antigravity 이미지 생성 에이전트');
});

test('WordPress credentials are unavailable for connections paused by the current plan', async () => {
    const registrations = [];
    let limit = 1;
    createBlogBetaRuntimeComposition({
        CONFIG: { platforms: { wordpress: { default_connection_id: 'wordpress-two', connections: [
            { id: 'wordpress-one', siteUrl: 'https://one.example', userId: 'one', app_password: 'one-secret', active: true },
            { id: 'wordpress-two', siteUrl: 'https://two.example', userId: 'two', app_password: 'two-secret', active: true }
        ] } } },
        License: { async checkLicenseStatus() {
            return { success: true, publishingConnectionLimits: { naver_blog: 1, wordpress_site: limit } };
        } },
        getAiModelCatalog: () => ({ text: [], image: [] }),
        corePluginRuntime: { ensurePlugins(ids, dependencies) {
            registrations.push({ ids, dependencies });
            return { executeOperation: async () => ({}) };
        } },
        imageOptimizationService: { async optimizeBuffer() {} }
    });
    const getCredentials = registrations[1].dependencies['wordpress-publisher'].getCredentials;
    assert.equal((await getCredentials()).userId, 'two');
    await assert.rejects(getCredentials({ connectionId: 'wordpress-one' }), { code: 'PUBLISH_CONNECTION_PAUSED' });
    limit = 2;
    assert.equal((await getCredentials({ connectionId: 'wordpress-one' })).userId, 'one');
    limit = 0;
    await assert.rejects(getCredentials({ connectionId: 'wordpress-two' }), { code: 'PUBLISH_CONNECTION_PAUSED' });
});

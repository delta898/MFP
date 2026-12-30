const test = require('node:test');
const assert = require('node:assert/strict');

const { createSettingsController } = require('./controller');
const { createSettingsRouteHandler } = require('./routes');

function createHarness() {
    const calls = [];
    const responses = [];
    const controller = createSettingsController({
        service: {
            async saveCoreConnectionSettings(body) {
                calls.push(body);
                return { scope: body.scope };
            },
            async saveAiRoleSettings(body) {
                calls.push(body);
                return { scope: body.scope };
            },
            async getCoreConnectionSettings() {
                return { fields: {} };
            },
            getNaverConnectionCatalog() { return { connections: [{ id: 'naver-one' }] }; },
            async getNaverConnectionSettings() { return { connections: [], connectionLimit: 1 }; },
            async saveNaverConnectionSettings(body) { calls.push(body); return { connections: body.connections, connectionLimit: 1 }; },
            async getWordPressConnectionSettings() { return { connections: [], connectionLimit: 1 }; },
            async saveWordPressConnectionSettings(body) { calls.push(body); return { connections: body.connections, connectionLimit: 1 }; },
            async getAiRoleSettings() {
                return { fields: {} };
            },
            async getOptionalServiceSettings() {
                return { fields: { NOTIFY_BITLY_TOKEN_CONFIGURED: true } };
            },
            async saveOptionalServiceSettings(body) {
                calls.push(body);
                return { scope: body.scope };
            },
            async getExternalConnectionSettings() {
                return { fields: { MCP_REMOTE_AUTH_TOKEN_CONFIGURED: true } };
            },
            async saveExternalConnectionSettings(body) {
                calls.push(body);
                return { scope: body.scope };
            },
            async getAppGeneralSettings() {
                return { fields: { LISTEN_HOST: '127.0.0.1', LISTEN_PORT: 4577 } };
            },
            async saveAppGeneralSettings(body) {
                calls.push(body);
                return { fields: body.values };
            },
            async getAppInputSettings() {
                return { fields: { TYPING_SPEED: 'NORMAL' } };
            },
            async saveAppInputSettings(body) {
                calls.push(body);
                return { fields: body.values };
            },
            async getCardNewsSourceSettings() {
                return { fields: { CARD_NEWS_BUILTIN_SOURCES: ['naver'], CARD_NEWS_RSS_SOURCES: [] } };
            },
            async saveCardNewsSourceSettings(body) {
                calls.push(body);
                return { fields: body.values };
            },
            async testOptionalServiceConnection(body) {
                calls.push(body);
                return { message: 'ok' };
            },
            async manageTelegramPairing(body) {
                calls.push(body);
                return { paired: true };
            }
        },
        sendSuccess: (_res, requestId, data) => responses.push({ ok: true, requestId, data }),
        sendError: (_res, requestId, status, code, message) => responses.push({ ok: false, requestId, status, code, message })
    });
    return { calls, responses, handler: createSettingsRouteHandler({ controller }) };
}

test('core connections route accepts scoped POST requests', async () => {
    const harness = createHarness();
    const requestBody = { scope: 'naver', values: { NAVER_ID: 'publisher' } };

    assert.equal(await harness.handler({
        pathname: '/api/v1/settings/core-connections',
        method: 'POST',
        requestId: 'core-1',
        requestBody
    }), true);
    assert.deepEqual(harness.calls, [requestBody]);
    assert.deepEqual(harness.responses[0].data, { scope: 'naver' });
});

test('WordPress connections route exposes catalog reads and saves', async () => {
    const harness = createHarness();
    const body = { defaultConnectionId: 'wordpress-one', connections: [{ id: 'wordpress-one', siteUrl: 'https://one.example', userId: 'editor', appPassword: 'secret' }] };
    await harness.handler({ pathname: '/api/v1/settings/wordpress-connections', method: 'GET', requestId: 'wp-get' });
    assert.equal(harness.responses[0].data.connectionLimit, 1);
    await harness.handler({ pathname: '/api/v1/settings/wordpress-connections', method: 'PUT', requestId: 'wp-put', requestBody: body });
    assert.deepEqual(harness.calls, [body]);
    assert.deepEqual(harness.responses[1].data.connections, body.connections);
});

test('Naver connections route exposes local catalog reads and saves', async () => {
    const harness = createHarness();
    const body = { defaultConnectionId: 'naver-one', connections: [{ id: 'naver-one', userId: 'one', blogId: 'one' }] };
    await harness.handler({ pathname: '/api/v1/settings/naver-connections', method: 'GET', requestId: 'naver-get' });
    assert.equal(harness.responses[0].data.connectionLimit, 1);
    await harness.handler({ pathname: '/api/v1/settings/naver-connections', method: 'PUT', requestId: 'naver-put', requestBody: body });
    assert.deepEqual(harness.calls, [body]);
    assert.deepEqual(harness.responses[1].data.connections, body.connections);
});

test('optional services route exposes safe reads and scoped connection actions', async () => {
    const harness = createHarness();
    await harness.handler({ pathname: '/api/v1/settings/optional-services', method: 'GET', requestId: 'optional-get' });
    assert.equal(harness.responses[0].data.fields.NOTIFY_BITLY_TOKEN_CONFIGURED, true);
    const body = { scope: 'bitly', values: { NOTIFY_BITLY_TOKEN: '' } };
    await harness.handler({ pathname: '/api/v1/settings/optional-services/test', method: 'POST', requestId: 'optional-test', requestBody: body });
    assert.deepEqual(harness.calls, [body]);
});

test('Telegram pairing route accepts the scoped pairing action', async () => {
    const harness = createHarness();
    const body = { action: 'complete', sessionId: 'session', code: 'ABCD2345' };
    await harness.handler({ pathname: '/api/v1/settings/telegram-pairing', method: 'POST', requestId: 'telegram-pair', requestBody: body });
    assert.deepEqual(harness.calls, [body]);
    assert.deepEqual(harness.responses[0].data, { paired: true });
});

test('external connections route exposes safe reads and scoped saves', async () => {
    const harness = createHarness();
    await harness.handler({ pathname: '/api/v1/settings/external-connections', method: 'GET', requestId: 'external-get' });
    assert.equal(harness.responses[0].data.fields.MCP_REMOTE_AUTH_TOKEN_CONFIGURED, true);
    const body = { scope: 'mcp', values: { MCP_REMOTE_ENABLED: true } };
    await harness.handler({ pathname: '/api/v1/settings/external-connections', method: 'POST', requestId: 'external-save', requestBody: body });
    assert.deepEqual(harness.calls, [body]);
    assert.deepEqual(harness.responses[1].data, { scope: 'mcp' });
});

test('app general route exposes the UI server address and applies scoped values', async () => {
    const harness = createHarness();
    await harness.handler({ pathname: '/api/v1/settings/app-general', method: 'GET', requestId: 'app-general-get' });
    assert.equal(harness.responses[0].data.fields.LISTEN_PORT, 4577);
    const body = { values: { LISTEN_HOST: '0.0.0.0', LISTEN_PORT: '4588' } };
    await harness.handler({ pathname: '/api/v1/settings/app-general', method: 'POST', requestId: 'app-general-save', requestBody: body });
    assert.deepEqual(harness.calls, [body]);
    assert.deepEqual(harness.responses[1].data, { fields: body.values });
});

test('app input route exposes and applies the Naver typing speed', async () => {
    const harness = createHarness();
    await harness.handler({ pathname: '/api/v1/settings/app-input', method: 'GET', requestId: 'app-input-get' });
    assert.equal(harness.responses[0].data.fields.TYPING_SPEED, 'NORMAL');
    const body = { values: { TYPING_SPEED: 'HUMAN' } };
    await harness.handler({ pathname: '/api/v1/settings/app-input', method: 'POST', requestId: 'app-input-save', requestBody: body });
    assert.deepEqual(harness.calls, [body]);
    assert.deepEqual(harness.responses[1].data, { fields: body.values });
});

test('card news source route exposes and applies only its source registry', async () => {
    const harness = createHarness();
    await harness.handler({ pathname: '/api/v1/settings/card-news-sources', method: 'GET', requestId: 'sources-get' });
    assert.deepEqual(harness.responses[0].data.fields.CARD_NEWS_BUILTIN_SOURCES, ['naver']);
    const body = { values: { CARD_NEWS_BUILTIN_SOURCES: ['wordpress'], CARD_NEWS_RSS_SOURCES: [] } };
    await harness.handler({ pathname: '/api/v1/settings/card-news-sources', method: 'POST', requestId: 'sources-save', requestBody: body });
    assert.deepEqual(harness.calls, [body]);
    assert.deepEqual(harness.responses[1].data, { fields: body.values });
});


test('AI roles route accepts scoped POST requests', async () => {
    const harness = createHarness();
    const requestBody = { scope: 'text', values: { provider: 'direct', name: 'model', baseUrl: 'https://example.com/v1' } };
    assert.equal(await harness.handler({
        pathname: '/api/v1/settings/ai-roles', method: 'POST', requestId: 'ai-1', requestBody
    }), true);
    assert.deepEqual(harness.calls, [requestBody]);
    assert.deepEqual(harness.responses[0].data, { scope: 'text' });
});

test('core connections route exposes a safe GET read and rejects unsupported methods', async () => {
    const harness = createHarness();

    await harness.handler({
        pathname: '/api/v1/settings/core-connections',
        method: 'GET',
        requestId: 'core-get'
    });
    assert.equal(harness.calls.length, 0);
    assert.deepEqual(harness.responses[0].data, { fields: {} });
    await harness.handler({
        pathname: '/api/v1/settings/core-connections',
        method: 'PUT',
        requestId: 'core-put'
    });
    assert.equal(harness.responses[1].status, 405);
    assert.equal(harness.responses[1].code, 'METHOD_NOT_ALLOWED');
});

test('Naver catalog route returns local accounts without requesting a plan limit', async () => {
    const harness = createHarness();
    await harness.handler({ pathname: '/api/v1/settings/naver-connections/catalog', method: 'GET', requestId: 'catalog' });
    assert.deepEqual(harness.responses[0].data.connections, [{ id: 'naver-one' }]);
    assert.equal(harness.responses[0].data.connectionLimit, undefined);
});

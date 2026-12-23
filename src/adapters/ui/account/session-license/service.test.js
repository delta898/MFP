const test = require('node:test');
const assert = require('node:assert/strict');
const { createSessionLicenseService } = require('./service');
const { createSessionLicenseController } = require('./controller');
const { createSessionLicenseRouteHandler } = require('./routes');

function createService(overrides = {}) {
    return createSessionLicenseService({
        License: {},
        parseBoolQuery(value) {
            return value === '1' || value === true;
        },
        toFeatureMap(value) {
            return value || {};
        },
        async checkNaverSessionForUi() {
            return { ok: false, reason: 'missing_auth' };
        },
        async logoutNaverSessionForUi() {
            return { ok: true, removed: true };
        },
        getNaverLoginStatus() {
            return { status: 'idle' };
        },
        getNaverLoginState() {
            return { status: 'idle' };
        },
        setNaverLoginState() {},
        async runNaverLoginFlowForUi() {},
        blogPublishingApplication: { async inspectWordPressConnection() { return { success: true }; } },
        CONFIG: {},
        recordWordPressVerification() {},
        ...overrides
    });
}

test('session service forces a fresh Naver session check when requested', async () => {
    let receivedOptions = null;
    const service = createService({
        async checkNaverSessionForUi(options) {
            receivedOptions = options;
            return { ok: true };
        }
    });

    const result = await service.getNaverSession({ forceRaw: '1' });

    assert.deepEqual(receivedOptions, { forceRefresh: true });
    assert.equal(result.valid, true);
    assert.ok(result.checkedAt);
});

test('session service returns an idempotent Naver logout result', async () => {
    const service = createService({
        async logoutNaverSessionForUi() {
            return { ok: true, removed: false };
        }
    });

    const result = await service.logoutNaverSession();

    assert.equal(result.loggedOut, true);
    assert.equal(result.removed, false);
    assert.match(result.message, /로그인 정보/);
});

test('license status and capability endpoints expose validated connection limits', async () => {
    const limits = { naver_blog: 3, wordpress_site: 5 };
    const service = createService({
        License: {
            async checkLicenseStatus() {
                return { success: true, planCode: 'pro', publishingConnectionLimits: limits };
            }
        }
    });

    assert.deepEqual((await service.getLicenseStatus({})).publishingConnectionLimits, limits);
    assert.deepEqual((await service.getCapabilities({})).publishingConnectionLimits, limits);
});

test('WordPress verification requires publish permission for public or scheduled posts', async () => {
    const received = [];
    const service = createService({
        blogPublishingApplication: {
            async inspectWordPressConnection(options) {
                received.push(options);
                return { success: true };
            }
        },
        CONFIG: {
            WORDPRESS_URL: 'https://blog.example',
            WORDPRESS_USER_ID: 'editor',
            WORDPRESS_APP_PASSWORD: 'app-password'
        }
    });

    await service.verifyWordPressAuth({ postStatus: 'draft' });
    await service.verifyWordPressAuth({ postStatus: 'publish' });
    await service.verifyWordPressAuth({ postStatus: 'schedule' });

    assert.deepEqual(received.map(({ requirePublish, requireEdit }) => ({ requirePublish, requireEdit })), [
        { requirePublish: false, requireEdit: true },
        { requirePublish: true, requireEdit: false },
        { requirePublish: true, requireEdit: false }
    ]);
    assert.ok(received.every((item) => !Object.hasOwn(item, 'credentials')));
});

test('WordPress verification records Host-owned connection settings and result', async () => {
    let recorded = null;
    let inspected = null;
    const service = createService({
        blogPublishingApplication: {
            async inspectWordPressConnection(options) {
                inspected = options;
                return { success: false, connected: false, message: '인증 실패' };
            }
        },
        CONFIG: {
            WORDPRESS_URL: 'https://legacy.example', WORDPRESS_USER_ID: 'legacy', WORDPRESS_APP_PASSWORD: 'legacy-secret',
            platforms: { wordpress: { connections: [{ id: 'wordpress-two', siteUrl: 'https://blog.example', userId: 'editor', app_password: 'stored-secret' }] } }
        },
        recordWordPressVerification(config, result) {
            recorded = { config, result };
        }
    });

    const result = await service.verifyWordPressAuth({ connectionId: 'wordpress-two' });

    assert.equal(result.success, false);
    assert.deepEqual(recorded, {
        config: {
            url: 'https://blog.example',
            userId: 'editor',
            appPassword: 'stored-secret'
        },
        result: { success: false, connected: false, message: '인증 실패' }
    });
    assert.deepEqual(inspected, { connectionId: 'wordpress-two', requirePublish: false, requireEdit: false });
});

test('WordPress verification rejects an unknown connection without recording against the default account', async () => {
    let recorded = false;
    const service = createService({
        CONFIG: { platforms: { wordpress: { connections: [
            { id: 'wordpress-known', siteUrl: 'https://blog.example', userId: 'editor', app_password: 'secret' }
        ] } } },
        recordWordPressVerification() { recorded = true; }
    });

    await assert.rejects(service.verifyWordPressAuth({ connectionId: 'wordpress-stale' }), {
        apiCode: 'WORDPRESS_CONNECTION_NOT_FOUND',
        status: 404
    });
    assert.equal(recorded, false);
});

test('WordPress verification rejects incomplete candidate credentials without invoking the Plugin', async () => {
    let inspectCalls = 0;
    const service = createService({
        CONFIG: {},
        blogPublishingApplication: {
            async inspectWordPressConnection() {
                inspectCalls += 1;
                return { success: true };
            }
        }
    });

    const result = await service.verifyWordPressAuth({ wordpressUrl: 'https://blog.example' });

    assert.equal(result.success, false);
    assert.equal(result.configured, false);
    assert.equal(inspectCalls, 0);
});

test('session route exposes Naver logout as a POST operation', async () => {
    let response = null;
    const controller = createSessionLicenseController({
        service: {
            async logoutNaverSession() {
                return { loggedOut: true };
            }
        },
        sendSuccess(_res, requestId, data) {
            response = { requestId, data };
            return true;
        },
        sendError() {
            throw new Error('unexpected error response');
        },
        logger: { info() {} }
    });
    const route = createSessionLicenseRouteHandler({ controller });

    const handled = await route({
        pathname: '/api/v1/session/naver-login/logout',
        method: 'POST',
        requestId: 'request-1',
        requestBody: {},
        searchParams: new URLSearchParams(),
        res: {}
    });

    assert.equal(handled, true);
    assert.deepEqual(response, {
        requestId: 'request-1',
        data: { loggedOut: true }
    });
});

const test = require('node:test');
const assert = require('node:assert/strict');

const {
    maskHardwareId,
    maskEmail,
    createAccountOverviewService
} = require('./application');

function createService(overrides = {}) {
    return createAccountOverviewService({
        License: {
            async checkLicenseStatus() {
                return {
                    success: true,
                    message: 'ok',
                    planCode: 'free',
                    planDisplayName: 'Free',
                    createdAt: '2026-06-01T00:00:00Z',
                    usageLimit: 15,
                    usageCount: 3,
                    remaining: 12,
                    publishingConnectionLimits: { naver_blog: 1, wordpress_site: 1 },
                    features: {
                        cmd_batch: true,
                        cmd_trends: false,
                        cmd_shopping: false,
                        enable_related_posts_auto_link: false,
                        enable_sns_distribution: false
                    }
                };
            }
        },
        CONFIG: {
            GOOGLE_SHEET_URL: 'https://docs.google.com/spreadsheets/d/example',
            GOOGLE_SHEET_AUTHORIZED_FILE_ID: 'example',
            WORDPRESS_URL: '',
            TEXT_MODEL_API_KEY: 'test-api-key',
            TEXT_MODEL: 'test-model'
        },
        APP_VERSION: '0.1.13',
        toFeatureMap: (value) => ({ ...value }),
        peekNaverSessionForUi: () => ({ ok: true, reason: '', message: 'valid', checkedAt: Date.now() }),
        peekGoogleOauthStatus: () => ({ state: 'connected_cached', connected: true, message: 'saved' }),
        resolveMachineId: () => 'raw-machine-id-must-not-leak',
        runtimeVersions: { node: '24.16.0', electron: '40.6.1' },
        platform: 'darwin',
        architecture: 'arm64',
        osRelease: () => '25.0.0',
        ...overrides
    });
}

test('maskHardwareId exposes only the original hardware ID suffix', () => {
    const hardwareId = maskHardwareId('0123456789abcdef');
    assert.equal(hardwareId, '******89abcdef');
    assert.equal(hardwareId.includes('01234567'), false);
});

test('maskEmail exposes only a small local-part prefix', () => {
    assert.equal(maskEmail('Delta898@Gmail.com'), 'de***@gmail.com');
    assert.equal(maskEmail('a@example.com'), 'a***@example.com');
    assert.equal(maskEmail('invalid'), '');
});

test('account overview exposes subscription, usage, device, and connection read models', async () => {
    const overview = await createService().getOverview();

    assert.equal(overview.identity.type, 'device_license');
    assert.equal(overview.subscription.plan_code, 'free');
    assert.equal(overview.subscription.status, 'active');
    assert.deepEqual(overview.usage, {
        mode: 'metered',
        limit: 15,
        used: 3,
        remaining: 12,
        monthly_limit: 15,
        monthly_used: 3,
        monthly_remaining: 12,
        credit_balance: 0,
        total_available: 12,
        resets_at: '',
        current_period_start_at: '',
        cycle: 'monthly'
    });
    assert.equal(overview.device.hw_id, '******not-leak');
    assert.equal(JSON.stringify(overview).includes('raw-machine-id-must-not-leak'), false);
    assert.equal(overview.connections.naver.status, 'connected');
    assert.equal(overview.connections.google_account.status, 'configured');
    assert.equal(overview.connections.google_sheets.status, 'configured');
    assert.equal(overview.connections.wordpress.status, 'not_configured');
    assert.deepEqual(overview.setup, {
        ready: true,
        ai: { configured: true, text_configured: true, image_configured: false },
        google: {
            configured: true,
            account_connected: true,
            spreadsheet_configured: true,
            transition_required: false
        },
        publishing_channel: {
            configured: true,
            naver_configured: true,
            wordpress_configured: false
        }
    });
    assert.deepEqual(overview.capabilities.items.map((item) => item.id), [
        'cmd_batch',
        'cmd_shopping',
        'enable_related_posts_auto_link',
        'enable_sns_distribution',
        'publishing_connection_limit_naver_blog',
        'publishing_connection_limit_wordpress_site'
    ]);
    assert.equal(overview.capabilities.items.find((item) => item.id === 'publishing_connection_limit_naver_blog').label, '네이버 블로그 연결 (최대 1개)');
    assert.equal(overview.capabilities.items.find((item) => item.id === 'publishing_connection_limit_wordpress_site').label, 'WordPress 블로그 연결 (최대 1개)');
    assert.equal(overview.capabilities.items.some((item) => item.label === '트렌드 수집'), false);
    assert.equal(overview.actions.find((item) => item.id === 'upgrade').enabled, false);
    assert.equal(overview.actions.find((item) => item.id === 'change_plan').enabled, false);
    assert.equal(overview.actions.find((item) => item.id === 'purchase_credits').enabled, false);
    assert.equal(overview.actions.find((item) => item.id === 'register_email').label, '이메일 등록');
    assert.equal(overview.actions.find((item) => item.id === 'register_email').enabled, true);
});

test('account overview leaves quota unknown when license status could not be verified', async () => {
    const overview = await createService({
        License: {
            async checkLicenseStatus() {
                return { success: false, code: 'LICENSE_NOT_ACTIVE', message: 'inactive' };
            },
            async getSmartUsageStatus() {
                return { success: false, items: [] };
            }
        }
    }).getOverview();

    assert.equal(overview.subscription.status, 'unavailable');
    assert.deepEqual(overview.usage, {
        mode: 'metered',
        limit: null,
        used: null,
        remaining: null,
        monthly_limit: null,
        monthly_used: null,
        monthly_remaining: null,
        credit_balance: null,
        total_available: null,
        resets_at: '',
        current_period_start_at: '',
        cycle: 'none'
    });
});

test('account overview receives trusted spreadsheet verification through its injected port', async () => {
    const service = createService({
        CONFIG: {
            GOOGLE_SHEET_URL: 'https://docs.google.com/spreadsheets/d/example',
            GOOGLE_SHEET_ID: 'example',
            GOOGLE_SHEET_AUTHORIZED_FILE_ID: 'example'
        },
        getSheetVerification: (spreadsheetId) => {
            assert.equal(spreadsheetId, 'example');
            return { status: 'connected', checked_at: '2026-10-18T00:00:00.000Z' };
        }
    });

    const overview = await service.getOverview();
    assert.deepEqual(overview.connections.google_sheets, {
        status: 'connected',
        checked_at: '2026-10-18T00:00:00.000Z'
    });
});

test('account overview identifies the next setup gaps without active Google network access', async () => {
    let googlePeekCount = 0;
    const service = createService({
        CONFIG: {
            GOOGLE_SHEET_URL: '',
            WORDPRESS_URL: '',
            TEXT_MODEL_API_KEY: '',
            TEXT_MODEL: ''
        },
        peekNaverSessionForUi: () => ({ ok: false, reason: 'not_checked', checked: false }),
        peekGoogleOauthStatus() {
            googlePeekCount += 1;
            return { state: 'disconnected', connected: false, message: 'not connected' };
        }
    });

    const overview = await service.getOverview();

    assert.equal(googlePeekCount, 1);
    assert.equal(overview.setup.ready, false);
    assert.deepEqual(overview.setup.ai, { configured: false, text_configured: false, image_configured: false });
    assert.deepEqual(overview.setup.google, {
        configured: false,
        account_connected: false,
        spreadsheet_configured: false,
        transition_required: false
    });
    assert.deepEqual(overview.setup.publishing_channel, {
        configured: false,
        naver_configured: false,
        wordpress_configured: false
    });
});

test('account overview keeps rendering when cached Google status inspection fails', async () => {
    const service = createService({
        peekGoogleOauthStatus() {
            throw new Error('token file unavailable');
        }
    });

    const overview = await service.getOverview();

    assert.equal(overview.connections.google_account.status, 'not_configured');
    assert.equal(overview.connections.google_account.reason, 'error');
    assert.equal(overview.connections.google_account.message, 'token file unavailable');
    assert.equal(overview.setup.google.account_connected, false);
    assert.equal(overview.setup.ready, false);
});

test('account overview accepts a complete direct text model without an API key', async () => {
    const service = createService({
        CONFIG: {
            GOOGLE_SHEET_URL: 'https://docs.google.com/spreadsheets/d/example',
            GOOGLE_SHEET_AUTHORIZED_FILE_ID: 'example',
            WORDPRESS_URL: '',
            TEXT_MODEL_PROVIDER: 'direct',
            TEXT_MODEL_NAME: 'local-model',
            TEXT_MODEL_BASE_URL: 'http://127.0.0.1:11434/v1/',
            TEXT_MODEL_API_KEY: ''
        }
    });

    const overview = await service.getOverview();

    assert.equal(overview.setup.ai.configured, true);
    assert.equal(overview.setup.ready, true);
});

test('account overview reads cached connection state without running an active Naver check', async () => {
    let peekCount = 0;
    const service = createService({
        CONFIG: {
            WORDPRESS_URL: 'https://blog.example',
            WORDPRESS_USER_ID: 'editor',
            WORDPRESS_APP_PASSWORD: 'wrong-password'
        },
        peekNaverSessionForUi() {
            peekCount += 1;
            return { ok: false, reason: 'not_checked', checked: false };
        },
        getWordPressVerification() {
            return { status: 'failed', message: '인증 실패', checked_at: '2026-09-02T00:00:00.000Z' };
        }
    });

    const overview = await service.getOverview();

    assert.equal(peekCount, 1);
    assert.equal(overview.connections.naver.status, 'unverified');
    assert.equal(overview.connections.wordpress.status, 'failed');
    assert.equal(overview.connections.wordpress.message, '인증 실패');
});

test('account overview uses active readiness to restore connections after app restart', async () => {
    const readinessCalls = [];
    const service = createService({
        CONFIG: {
            WORDPRESS_URL: 'https://blog.example',
            WORDPRESS_USER_ID: 'editor',
            WORDPRESS_APP_PASSWORD: 'app-password'
        },
        peekNaverSessionForUi() {
            throw new Error('active readiness should replace the process-local peek');
        },
        async getConnectionReadiness(options) {
            readinessCalls.push(options);
            return {
                naver: { ok: true, checkedAt: Date.now() },
                wordpress: { status: 'connected', connected: true, checked_at: '2026-09-02T07:00:00.000Z' }
            };
        }
    });

    const overview = await service.getOverview({ force: false });

    assert.deepEqual(readinessCalls, [{ force: false }]);
    assert.equal(overview.connections.naver.status, 'connected');
    assert.equal(overview.connections.wordpress.status, 'connected');
});

test('account overview exposes smart capability usage separately from publishing quota', async () => {
    const service = createService({
        License: {
            async checkLicenseStatus() {
                return { success: true, planCode: 'free', planDisplayName: 'Free', remaining: 12, usageLimit: 15, usageCount: 3, features: {} };
            },
            async getSmartUsageStatus() {
                return {
                    success: true,
                    cycle: 'monthly',
                    items: [{ capability: 'content_idea', limit: 20, used: 3, remaining: 17, request_limit: 2 }]
                };
            }
        }
    });

    const overview = await service.getOverview();
    assert.equal(overview.usage.remaining, 12);
    assert.deepEqual(overview.smart_usage.items, [{
        capability: 'content_idea',
        label: '글감 추천',
        limit: 20,
        used: 3,
        remaining: 17,
        requestLimit: 2,
        requestsRemaining: null
    }]);
});

test('account overview exposes a verified email contact when license has email', async () => {
    const service = createService({
        License: {
            async checkLicenseStatus() {
                return {
                    success: true,
                    message: 'ok',
                    planCode: 'free',
                    planDisplayName: 'Free',
                    email: 'delta898@gmail.com',
                    quotaCycle: 'monthly',
                    currentPeriodStartAt: '2026-06-01T00:00:00Z',
                    nextResetAt: '2026-07-01T00:00:00Z',
                    usageLimit: 20,
                    usageCount: 0,
                    remaining: 20,
                    features: {
                        cmd_batch: true,
                        cmd_trends: false,
                        cmd_shopping: false,
                        enable_related_posts_auto_link: false,
                        enable_sns_distribution: true
                    }
                };
            }
        }
    });

    const overview = await service.getOverview();
    assert.equal(overview.identity.label, '이메일 연결됨');
    assert.equal(overview.identity.email, 'delta898@gmail.com');
    assert.equal(overview.identity.email_masked, 'de***@gmail.com');
    assert.equal(overview.identity.email_verified, true);
    assert.equal(overview.usage.cycle, 'monthly');
    assert.equal(overview.usage.current_period_start_at, '2026-06-01T00:00:00Z');
    assert.equal(overview.usage.resets_at, '2026-07-01T00:00:00Z');
    assert.equal(overview.actions.find((item) => item.id === 'register_email').label, '이메일 변경');
    assert.equal(overview.actions.find((item) => item.id === 'register_email').mode, 'change');
});

test('account overview separates monthly quota from purchased credits', async () => {
    const service = createService({
        License: {
            async checkLicenseStatus() {
                return {
                    success: true,
                    message: 'ok',
                    planCode: 'pro',
                    planDisplayName: 'Pro',
                    quotaCycle: 'monthly',
                    usageLimit: 100,
                    usageCount: 8,
                    remaining: 92,
                    creditBalance: 30,
                    features: {
                        cmd_batch: true,
                        cmd_trends: true,
                        cmd_shopping: true,
                        enable_related_posts_auto_link: true,
                        enable_sns_distribution: true
                    }
                };
            }
        }
    });

    const overview = await service.getOverview();
    assert.equal(overview.usage.monthly_limit, 100);
    assert.equal(overview.usage.monthly_used, 8);
    assert.equal(overview.usage.monthly_remaining, 92);
    assert.equal(overview.usage.credit_balance, 30);
    assert.equal(overview.usage.total_available, 122);
});

test('account overview forwards force refresh to license status', async () => {
    const calls = [];
    const service = createService({
        License: {
            async checkLicenseStatus(options) {
                calls.push(options);
                return {
                    success: true,
                    message: 'ok',
                    planCode: 'free',
                    planDisplayName: 'Free',
                    usageLimit: 20,
                    usageCount: 0,
                    remaining: 20,
                    features: {
                        cmd_batch: true,
                        cmd_trends: false,
                        cmd_shopping: false,
                        enable_related_posts_auto_link: false,
                        enable_sns_distribution: false
                    }
                };
            }
        }
    });

    await service.getOverview({ quiet: true, force: true });
    assert.equal(calls[0].force, true);
    assert.equal(calls[0].quiet, true);
});

test('account overview keeps exhausted license context available to the UI', async () => {
    const service = createService({
        License: {
            async checkLicenseStatus() {
                return {
                    success: false,
                    message: '라이선스 사용 횟수를 모두 사용했습니다.',
                    planCode: 'test',
                    planDisplayName: 'Tester',
                    usageLimit: 20,
                    usageCount: 20,
                    remaining: 0,
                    features: {}
                };
            }
        }
    });

    const overview = await service.getOverview();
    assert.equal(overview.subscription.status, 'quota_exhausted');
    assert.equal(overview.usage.remaining, 0);
    assert.equal(overview.actions.find((item) => item.id === 'upgrade_free')?.enabled, true);
});

test('account overview does not render a zero usage limit as a real quota', async () => {
    const service = createService({
        License: {
            async checkLicenseStatus() {
                return {
                    success: false,
                    message: 'test 플랜 1회 사용이 종료되었습니다.',
                    planCode: 'test',
                    planDisplayName: 'Tester',
                    usageLimit: 0,
                    usageCount: 0,
                    remaining: 0,
                    features: {}
                };
            }
        }
    });

    const overview = await service.getOverview();
    assert.equal(overview.subscription.status, 'quota_exhausted');
    assert.equal(overview.usage.limit, null);
    assert.equal(overview.usage.used, 0);
    assert.equal(overview.usage.remaining, 0);
});

test('account overview keeps setup guidance available when license context is unavailable', async () => {
    const service = createService({
        License: {
            async checkLicenseStatus() {
                return { success: false, message: '서버 연결 실패' };
            }
        },
        CONFIG: {
            GOOGLE_SHEET_URL: '',
            TEXT_MODEL: '',
            TEXT_MODEL_API_KEY: '',
            CONFIG_IS_NAVER_SET: false,
            CONFIG_IS_WP_SET: false
        },
        peekNaverSessionForUi: () => ({ ok: false, reason: 'not_checked', message: '' }),
        peekGoogleOauthStatus: () => ({ state: 'disconnected', connected: false })
    });

    const overview = await service.getOverview();

    assert.equal(overview.subscription.status, 'unavailable');
    assert.equal(overview.subscription.message, '서버 연결 실패');
    assert.equal(overview.usage.remaining, null);
    assert.equal(overview.setup.ready, false);
    assert.equal(overview.setup.ai.configured, false);
    assert.equal(overview.setup.google.configured, false);
    assert.equal(overview.setup.publishing_channel.configured, false);
});

test('account overview rejects invalid feature policy even with plan context', async () => {
    const service = createService({
        License: {
            async checkLicenseStatus() {
                return {
                    success: false,
                    code: 'LICENSE_FEATURE_POLICY_INVALID',
                    message: '라이선스 기능 정책이 올바르지 않습니다.',
                    planCode: 'free',
                    remaining: 10
                };
            }
        }
    });

    await assert.rejects(() => service.getOverview(), /기능 정책이 올바르지 않습니다/);
});

test('usage cache is read without contacting license or connection services', async () => {
    const status = { success: true, planCode: 'free', usageLimit: 15, usageCount: 3, remaining: 12 };
    const service = createService({
        License: {
            peekLicenseStatus: () => ({ status, checkedAt: 1700000000000, stale: true }),
            checkLicenseStatus: () => { throw new Error('unexpected license call'); },
            getSmartUsageStatus: () => { throw new Error('unexpected smart usage call'); }
        },
        getConnectionReadiness: () => { throw new Error('unexpected connection call'); }
    });
    const result = await service.getUsageOverview({ cached: true });
    assert.equal(result.usage.remaining, 12);
    assert.equal(result.stale, true);
    assert.equal(result.checked_at, new Date(1700000000000).toISOString());
});

test('usage refresh preserves the last valid result on license failure', async () => {
    const status = { success: true, planCode: 'free', usageLimit: 15, usageCount: 3, remaining: 12 };
    const service = createService({
        License: {
            peekLicenseStatus: () => ({ status, checkedAt: 1700000000000, stale: false }),
            checkLicenseStatus: async () => ({ success: false, message: 'offline' })
        }
    });
    const result = await service.getUsageOverview({ force: true });
    assert.equal(result.usage.remaining, 12);
    assert.equal(result.stale, true);
});

test('usage refresh reports failure without a previous result', async () => {
    const service = createService({
        License: { checkLicenseStatus: async () => ({ success: false, message: 'offline' }) }
    });
    assert.equal(await service.getUsageOverview({ cached: true }), null);
    await assert.rejects(() => service.getUsageOverview(), /offline/);
});

test('usage refresh reports a verified exhausted quota over an older balance', async () => {
    const service = createService({
        License: {
            peekLicenseStatus: () => ({ status: { success: true, remaining: 12 }, checkedAt: 1700000000000 }),
            checkLicenseStatus: async () => ({ success: false, planCode: 'free', usageLimit: 15, usageCount: 15, remaining: 0 })
        }
    });
    assert.equal((await service.getUsageOverview()).usage.remaining, 0);
});

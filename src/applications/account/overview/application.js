const { normalizeSmartUsageItems } = require('../../../services/licensing/smart-usage');
const { buildSetupReadiness } = require('../../../services/configuration-readiness/service');

const FEATURE_LABELS = {
    cmd_batch: '일괄·자동 발행',
    cmd_shopping: '쇼핑커넥트',
    enable_related_posts_auto_link: '연관 글 자동 연결',
    enable_sns_distribution: 'SNS 자동 발행'
};

function maskHardwareId(machineId, visibleSuffixLength = 8) {
    const raw = String(machineId || '').trim();
    if (!raw) return '';
    const suffixLength = Math.max(1, Number.parseInt(visibleSuffixLength, 10) || 8);
    return `******${raw.slice(-suffixLength)}`;
}

function maskEmail(email) {
    const raw = String(email || '').trim().toLowerCase();
    if (!raw || !raw.includes('@')) return '';
    const [localPart, domainPart] = raw.split('@');
    if (!localPart || !domainPart) return '';
    const visibleLocal = localPart.length <= 2 ? localPart.slice(0, 1) : localPart.slice(0, 2);
    return `${visibleLocal}***@${domainPart}`;
}

function normalizeConnection(status, extra = {}) {
    return {
        status: String(status || 'unknown').trim() || 'unknown',
        ...extra
    };
}

function buildFeatureItems(features = {}, publishingConnectionLimits = null) {
    const items = [];
    Object.entries(FEATURE_LABELS).forEach(([key, label]) => {
        if (!Object.prototype.hasOwnProperty.call(features, key)) return;
        const raw = features[key];
        items.push({
            id: key,
            label,
            enabled: raw === true || raw === 1 || String(raw).toLowerCase() === 'true',
            value: raw
        });
    });

    const connectionLabels = [
        ['naver_blog', '네이버 블로그 연결'],
        ['wordpress_site', 'WordPress 블로그 연결']
    ];
    connectionLabels.forEach(([provider, label]) => {
        const limit = publishingConnectionLimits?.[provider];
        if (!Number.isSafeInteger(limit) || limit < 0) return;
        items.push({
            id: `publishing_connection_limit_${provider}`,
            label: `${label} (최대 ${limit}개)`,
            enabled: limit > 0,
            value: limit
        });
    });

    return items;
}

function normalizeUsageReadModel(licenseStatus = {}) {
    const hasUnverifiedLicenseContext = licenseStatus?.success !== true
        && !String(licenseStatus?.planCode || '').trim()
        && licenseStatus?.usageLimit == null
        && licenseStatus?.usageCount == null
        && licenseStatus?.remaining == null;
    if (hasUnverifiedLicenseContext) {
        return {
            mode: 'metered',
            limit: null,
            used: null,
            remaining: null,
            creditBalance: null,
            totalAvailable: null,
            exhausted: false
        };
    }
    const rawLimit = Number(licenseStatus?.usageLimit);
    const rawUsed = Number(licenseStatus?.usageCount);
    const rawRemaining = Number(licenseStatus?.remaining);
    const rawCreditBalance = Number(
        licenseStatus?.creditBalance
        ?? licenseStatus?.credit_balance
        ?? licenseStatus?.creditUnits
        ?? licenseStatus?.credit_units
        ?? 0
    );
    const remaining = Number.isFinite(rawRemaining) ? rawRemaining : null;
    const unlimited = rawLimit === -1 || remaining === -1;
    const exhausted = !unlimited && remaining === 0 && licenseStatus?.success !== true;
    const creditBalance = Number.isFinite(rawCreditBalance) && rawCreditBalance > 0 ? rawCreditBalance : 0;

    if (unlimited) {
        return {
            mode: 'unlimited',
            limit: -1,
            used: Number.isFinite(rawUsed) ? rawUsed : null,
            remaining: -1,
            creditBalance,
            totalAvailable: -1,
            exhausted
        };
    }

    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : null;
    const used = Number.isFinite(rawUsed) && rawUsed >= 0 ? rawUsed : null;
    const monthlyRemaining = Number.isFinite(remaining) && remaining > 0 ? remaining : 0;

    return {
        mode: 'metered',
        limit,
        used,
        remaining,
        creditBalance,
        totalAvailable: monthlyRemaining + creditBalance,
        exhausted
    };
}

function normalizeQuotaCycle(licenseStatus = {}, planCode = '') {
    const raw = String(licenseStatus?.quotaCycle || '').trim().toLowerCase();
    if (raw) return raw;
    return planCode === 'free' ? 'monthly' : 'none';
}

function buildAccountActions({ planCode, usage, hasVerifiedEmail = false } = {}) {
    const actions = [
        {
            id: 'register_email',
            enabled: true,
            label: hasVerifiedEmail ? '이메일 변경' : '이메일 등록',
            reason: hasVerifiedEmail
                ? '새 이메일 인증 후 라이선스 복구 이메일을 변경합니다.'
                : '이메일 인증 후 라이선스 복구와 플랜 관리에 사용합니다.',
            mode: hasVerifiedEmail ? 'change' : 'register',
            requires_email: true
        },
        { id: 'upgrade', enabled: false, label: '유료 플랜 준비 중', reason: '외부 결제 연동 후 제공됩니다.' },
        { id: 'manage_subscription', enabled: false, label: '구독 관리', reason: '결제 관리 기능을 준비 중입니다.' },
        { id: 'change_plan', enabled: false, label: '구독 / 플랜 변경', reason: '구독 결제 기능을 준비 중입니다.' },
        { id: 'purchase_credits', enabled: false, label: '크레딧 충전', reason: '크레딧 결제 기능을 준비 중입니다.' }
    ];

    if (planCode === 'test' && usage?.exhausted) {
        actions.push({
            id: 'upgrade_free',
            enabled: true,
            label: 'Free Plan으로 전환',
            reason: 'Tester Plan 사용량을 모두 사용했습니다. 이메일 확인 후 Free Plan으로 전환할 수 있습니다.',
            target_plan: 'free',
            requires_email: true
        });
    }

    return actions;
}

function createAccountOverviewService(deps = {}) {
    const {
        License,
        CONFIG = {},
        APP_VERSION = '',
        toFeatureMap = (value) => value || {},
        peekNaverSessionForUi = () => ({ ok: false, reason: 'not_checked', checked: false, message: '' }),
        peekGoogleOauthStatus = () => ({ state: 'disconnected', connected: false }),
        getWordPressVerification = () => null,
        getConnectionReadiness = null,
        resolveMachineId = () => '',
        runtimeVersions = {},
        platform = '',
        architecture = '',
        osRelease = () => '',
        getSheetVerification = () => null
    } = deps;

    if (!License || typeof License.checkLicenseStatus !== 'function') {
        throw new Error('License.checkLicenseStatus is required');
    }

    function buildUsageOverview(status, checkedAt, stale = false) {
        const usage = normalizeUsageReadModel(status);
        const planCode = String(status?.planCode || '').trim().toLowerCase();
        const cycle = normalizeQuotaCycle(status, planCode);
        return {
            subscription: { plan_code: planCode, plan_name: String(status?.planDisplayName || status?.planCode || '').trim() },
            usage: {
                mode: usage.mode, limit: usage.limit, used: usage.used, remaining: usage.remaining,
                credit_balance: usage.creditBalance, total_available: usage.totalAvailable, cycle,
                resets_at: String(status?.nextResetAt || '').trim()
            },
            checked_at: checkedAt ? new Date(checkedAt).toISOString() : '',
            stale
        };
    }

    async function getUsageOverview({ cached = false, force = false } = {}) {
        const previous = typeof License.peekLicenseStatus === 'function' ? License.peekLicenseStatus() : null;
        if (cached) return previous ? buildUsageOverview(previous.status, previous.checkedAt, previous.stale) : null;
        const status = await License.checkLicenseStatus({ quiet: true, force });
        if (status?.success !== true) {
            const exhausted = status?.code !== 'LICENSE_FEATURE_POLICY_INVALID'
                && status?.remaining === 0 && Number(status?.usageLimit) > 0
                && Number(status?.usageCount) >= Number(status.usageLimit);
            if (exhausted) return buildUsageOverview(status, Date.now(), false);
            if (previous) return buildUsageOverview(previous.status, previous.checkedAt, true);
            throw new Error(status?.message || '이용 횟수를 확인하지 못했습니다.');
        }
        const current = typeof License.peekLicenseStatus === 'function' ? License.peekLicenseStatus() : null;
        return buildUsageOverview(status, current?.checkedAt || Date.now(), false);
    }

    async function getOverview({ quiet = true, force = false } = {}) {
        const [licenseStatus, smartUsageStatus, connectionReadiness] = await Promise.all([
            License.checkLicenseStatus({ quiet, force }),
            typeof License.getSmartUsageStatus === 'function'
                ? License.getSmartUsageStatus()
                : Promise.resolve({ success: false, items: [] }),
            typeof getConnectionReadiness === 'function'
                ? getConnectionReadiness({ force })
                : Promise.resolve(null)
        ]);
        const naverSession = connectionReadiness?.naver || peekNaverSessionForUi();
        let googleOauth;
        try {
            googleOauth = peekGoogleOauthStatus();
        } catch (error) {
            googleOauth = {
                state: 'error',
                connected: false,
                message: String(error?.message || 'Google 연결 상태를 확인하지 못했습니다.')
            };
        }

        if (licenseStatus?.code === 'LICENSE_FEATURE_POLICY_INVALID') {
            throw new Error(licenseStatus.message || '라이선스 기능 정책이 올바르지 않습니다.');
        }
        const features = toFeatureMap(licenseStatus?.features || {});
        const publishingConnectionLimits = licenseStatus?.publishingConnectionLimits || null;
        const usage = normalizeUsageReadModel(licenseStatus);
        const planCode = String(licenseStatus?.planCode || '').trim().toLowerCase();
        const quotaCycle = normalizeQuotaCycle(licenseStatus, planCode);
        const email = String(licenseStatus?.email || '').trim().toLowerCase();
        const hasVerifiedEmail = Boolean(email);
        const actions = buildAccountActions({ planCode, usage, hasVerifiedEmail });
        const smartUsageItems = smartUsageStatus?.success === true
            ? normalizeSmartUsageItems(smartUsageStatus.items)
            : [];

        let hardwareId = '';
        try {
            hardwareId = maskHardwareId(resolveMachineId());
        } catch (_ignore) { }

        const googleAccountConnected = googleOauth?.connected === true
            || ['connected', 'connected_cached'].includes(String(googleOauth?.state || '').trim());
        const setup = buildSetupReadiness({
            CONFIG,
            googleOauth,
            naverConnected: naverSession?.ok === true
        });
        const googleConfigured = setup.google.spreadsheet_configured;
        const wordpressConfigured = setup.publishing_channel.wordpress_configured;
        const wordpressVerification = wordpressConfigured
            ? (connectionReadiness?.wordpress || getWordPressVerification({
                url: CONFIG.WORDPRESS_URL,
                userId: CONFIG.WORDPRESS_USER_ID,
                appPassword: CONFIG.WORDPRESS_APP_PASSWORD
            }))
            : null;
        const sheetVerification = (() => {
            const sheetId = String(CONFIG.GOOGLE_SHEET_ID || '').trim();
            if (!googleConfigured || !sheetId) return null;
            const record = getSheetVerification(sheetId);
            if (!record) return null;
            if (record.status === 'failed') return record;
            return record;
        })();

        return {
            identity: {
                type: 'device_license',
                account_id: null,
                email,
                email_masked: maskEmail(email),
                email_verified: hasVerifiedEmail,
                label: hasVerifiedEmail ? '이메일 연결됨' : '기기 라이선스로 사용 중',
                purpose: '라이선스 복구와 플랜 관리에 사용됩니다.'
            },
            subscription: {
                plan_code: planCode,
                plan_name: String(licenseStatus?.planDisplayName || licenseStatus?.planCode || '').trim(),
                status: usage.exhausted ? 'quota_exhausted' : (licenseStatus?.success ? 'active' : 'unavailable'),
                billing_managed: false,
                created_at: String(licenseStatus?.createdAt || '').trim(),
                current_period_end: '',
                cancel_at_period_end: false,
                message: String(licenseStatus?.message || '').trim()
            },
            usage: {
                mode: usage.mode,
                limit: usage.limit,
                used: usage.used,
                remaining: usage.remaining,
                monthly_limit: quotaCycle === 'monthly' ? usage.limit : null,
                monthly_used: quotaCycle === 'monthly' ? usage.used : null,
                monthly_remaining: quotaCycle === 'monthly' ? usage.remaining : null,
                credit_balance: usage.creditBalance,
                total_available: usage.totalAvailable,
                resets_at: String(licenseStatus?.nextResetAt || '').trim(),
                current_period_start_at: String(licenseStatus?.currentPeriodStartAt || '').trim(),
                cycle: quotaCycle
            },
            capabilities: {
                features,
                items: buildFeatureItems(features, publishingConnectionLimits)
            },
            smart_usage: {
                cycle: String(smartUsageStatus?.cycle || 'monthly').trim() || 'monthly',
                current_period_start_at: String(smartUsageStatus?.current_period_start_at || '').trim(),
                next_reset_at: String(smartUsageStatus?.next_reset_at || '').trim(),
                items: smartUsageItems
            },
            device: {
                hw_id: hardwareId,
                platform: String(platform || '').trim(),
                arch: String(architecture || '').trim(),
                os_release: String(osRelease() || '').trim(),
                app_version: String(APP_VERSION || '').trim(),
                node_version: String(runtimeVersions?.node || '').trim(),
                electron_version: String(runtimeVersions?.electron || '').trim()
            },
            connections: {
                naver: normalizeConnection(
                    naverSession?.ok ? 'connected' : (naverSession?.reason === 'not_checked' ? 'unverified' : 'not_connected'), {
                    reason: String(naverSession?.reason || '').trim(),
                    message: String(naverSession?.message || '').trim(),
                    checked_at: naverSession?.checkedAt ? new Date(naverSession.checkedAt).toISOString() : ''
                }),
                google_account: normalizeConnection(googleAccountConnected ? 'configured' : 'not_configured', {
                    reason: String(googleOauth?.state || '').trim(),
                    message: String(googleOauth?.message || '').trim()
                }),
                google_sheets: normalizeConnection(
                    !googleConfigured
                        ? 'not_configured'
                        : (sheetVerification?.status === 'connected' ? 'connected'
                            : (sheetVerification?.status === 'failed' ? 'failed' : 'configured')),
                    sheetVerification || {}
                ),
                wordpress: normalizeConnection(
                    !wordpressConfigured
                        ? 'not_configured'
                        : (wordpressVerification?.status || 'unverified'),
                    wordpressVerification || {}
                )
            },
            setup,
            actions,
            generated_at: new Date().toISOString()
        };
    }

    return { getOverview, getUsageOverview };
}

module.exports = {
    FEATURE_LABELS,
    maskHardwareId,
    maskEmail,
    buildFeatureItems,
    normalizeUsageReadModel,
    normalizeQuotaCycle,
    buildAccountActions,
    createAccountOverviewService
};

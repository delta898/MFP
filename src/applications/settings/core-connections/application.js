'use strict';

const { randomUUID } = require('node:crypto');
const { normalizeConnectionCatalog, createLegacyNaverConnection, createLegacyWordPressConnection, normalizeConnectionId } = require('../../../services/publishing-connections/connection-catalog');

function createSettingsValidationError(code, message, status = 400) {
    return Object.assign(new Error(message), { code, status });
}

function extractSpreadsheetId(value) {
    const match = String(value || '').trim().match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/i);
    return match?.[1] || '';
}

function normalizeCoreConnectionSettings(requestBody = {}) {
    const scope = String(requestBody.scope || '').trim().toLowerCase();
    const values = requestBody.values && typeof requestBody.values === 'object' ? requestBody.values : {};

    if (!['content', 'naver', 'wordpress'].includes(scope)) {
        throw createSettingsValidationError('CORE_CONNECTION_SCOPE_INVALID', '저장할 기본 연결 항목을 확인해 주세요.');
    }
    if (scope === 'content') {
        const GOOGLE_SHEET_URL = String(values.GOOGLE_SHEET_URL || '').trim();
        const GOOGLE_SHEET_TITLE = String(values.GOOGLE_SHEET_TITLE || '').trim().slice(0, 200);
        const GOOGLE_SHEET_AUTHORIZED_FILE_ID = String(values.GOOGLE_SHEET_AUTHORIZED_FILE_ID || '').trim().slice(0, 200);
        let parsedUrl;
        try { parsedUrl = new URL(GOOGLE_SHEET_URL); }
        catch (_error) {
            throw createSettingsValidationError('GOOGLE_SHEET_URL_INVALID', '올바른 Google Spreadsheet 주소를 입력해 주세요.');
        }
        const spreadsheetId = extractSpreadsheetId(GOOGLE_SHEET_URL);
        if (parsedUrl.protocol !== 'https:' || parsedUrl.hostname !== 'docs.google.com' || !spreadsheetId) {
            throw createSettingsValidationError('GOOGLE_SHEET_URL_INVALID', 'Google Spreadsheet의 HTTPS 주소를 입력해 주세요.');
        }
        if (GOOGLE_SHEET_AUTHORIZED_FILE_ID && GOOGLE_SHEET_AUTHORIZED_FILE_ID !== spreadsheetId) {
            throw createSettingsValidationError('GOOGLE_SHEET_AUTHORIZATION_MISMATCH', '선택한 Spreadsheet와 연결 주소가 일치하지 않습니다. 파일을 다시 선택해 주세요.');
        }
        return { scope, fields: {
            GOOGLE_SHEET_URL: `https://docs.google.com/spreadsheets/d/${spreadsheetId}`,
            GOOGLE_SHEET_ID: spreadsheetId,
            GOOGLE_SHEET_TITLE,
            GOOGLE_SHEET_AUTHORIZED_FILE_ID
        } };
    }
    if (scope === 'naver') {
        const NAVER_ID = String(values.NAVER_ID || '').trim();
        if (!NAVER_ID) throw createSettingsValidationError('NAVER_ID_REQUIRED', '네이버 아이디를 입력해 주세요.');
        return { scope, fields: { NAVER_ID } };
    }

    const WORDPRESS_URL = String(values.WORDPRESS_URL || '').trim();
    const WORDPRESS_USER_ID = String(values.WORDPRESS_USER_ID || '').trim();
    const WORDPRESS_APP_PASSWORD = String(values.WORDPRESS_APP_PASSWORD || '').trim();
    if (!WORDPRESS_URL || !WORDPRESS_USER_ID) {
        throw createSettingsValidationError('WORDPRESS_CONNECTION_REQUIRED', '사이트 주소, 사용자 ID와 애플리케이션 비밀번호를 모두 입력해 주세요.');
    }
    try {
        const parsedUrl = new URL(WORDPRESS_URL);
        if (!['http:', 'https:'].includes(parsedUrl.protocol)) throw new Error('unsupported protocol');
    } catch (_error) {
        throw createSettingsValidationError('WORDPRESS_URL_INVALID', '올바른 워드프레스 사이트 주소를 입력해 주세요.');
    }
    return { scope, fields: { WORDPRESS_URL, WORDPRESS_USER_ID, WORDPRESS_APP_PASSWORD } };
}

function applyCoreConnectionSettings(structuredConfig = {}, normalized = {}) {
    const { scope, fields = {} } = normalized;
    if (scope === 'content') {
        structuredConfig.general = structuredConfig.general && typeof structuredConfig.general === 'object' ? structuredConfig.general : {};
        structuredConfig.general.google_sheet_url = fields.GOOGLE_SHEET_URL;
        structuredConfig.general.google_sheet_title = fields.GOOGLE_SHEET_TITLE || '';
        structuredConfig.general.google_sheet_authorized_file_id = fields.GOOGLE_SHEET_AUTHORIZED_FILE_ID || '';
    } else if (scope === 'naver') {
        structuredConfig.platforms = structuredConfig.platforms && typeof structuredConfig.platforms === 'object' ? structuredConfig.platforms : {};
        structuredConfig.platforms.naver = structuredConfig.platforms.naver && typeof structuredConfig.platforms.naver === 'object' ? structuredConfig.platforms.naver : {};
        structuredConfig.platforms.naver.user_id = fields.NAVER_ID;
    } else if (scope === 'wordpress') {
        structuredConfig.platforms = structuredConfig.platforms && typeof structuredConfig.platforms === 'object' ? structuredConfig.platforms : {};
        structuredConfig.platforms.wordpress = structuredConfig.platforms.wordpress && typeof structuredConfig.platforms.wordpress === 'object' ? structuredConfig.platforms.wordpress : {};
        structuredConfig.platforms.wordpress.url = fields.WORDPRESS_URL;
        structuredConfig.platforms.wordpress.user_id = fields.WORDPRESS_USER_ID;
        if (fields.WORDPRESS_APP_PASSWORD) structuredConfig.platforms.wordpress.app_password = fields.WORDPRESS_APP_PASSWORD;
    }
    return structuredConfig;
}

function createSettingsCoreConnectionsApplication(deps = {}) {
    const { config = {}, configRepository, buildMajorSettings, getNaverConnectionLimit = () => 1, getWordPressConnectionLimit = () => 1, getWordPressVerification = () => null } = deps;

    function readNaverConnectionCatalog(document = {}) {
        const naver = document.platforms?.naver || {};
        const configured = normalizeConnectionCatalog({
            connections: naver.connections,
            defaultConnectionId: naver.default_connection_id
        });
        if (configured.connections.length) return configured;
        const legacy = createLegacyNaverConnection(naver.user_id || config.NAVER_ID);
        return normalizeConnectionCatalog({
            connections: legacy ? [legacy] : [],
            defaultConnectionId: legacy?.id || ''
        });
    }

    async function getNaverConnectionSettings() {
        const { document } = configRepository.read();
        const catalog = readNaverConnectionCatalog(document);
        return { ...catalog, connectionLimit: Math.max(1, Number(await getNaverConnectionLimit()) || 1) };
    }

    async function saveNaverConnectionSettings(requestBody = {}) {
        const connectionLimit = Math.max(1, Number(await getNaverConnectionLimit()) || 1);
        const existingRead = configRepository.read();
        const existingCatalog = readNaverConnectionCatalog(existingRead.document);
        const submitted = Array.isArray(requestBody.connections) ? requestBody.connections : [];
        const seen = new Set();
        const connections = submitted.map((item) => {
            const id = normalizeConnectionId(item?.id || '') || `naver-${randomUUID()}`;
            if (!/^[a-z0-9][a-z0-9_-]{2,79}$/.test(id)) {
                throw createSettingsValidationError('NAVER_CONNECTION_ID_INVALID', '네이버 연결 ID 형식이 올바르지 않습니다.');
            }
            const existing = existingCatalog.connections.find((connection) => connection.id === id);
            const userId = existing ? existing.userId : String(item?.userId || '').trim();
            const blogId = existing ? existing.blogId : String(item?.blogId || userId).trim();
            const label = String(item?.label || blogId).trim().slice(0, 100);
            if (!userId || !blogId) throw createSettingsValidationError('NAVER_CONNECTION_INVALID', '각 네이버 연결의 로그인 ID와 블로그 ID를 입력해 주세요.');
            if (seen.has(id)) throw createSettingsValidationError('NAVER_CONNECTION_DUPLICATE', '중복된 네이버 연결이 있습니다.');
            seen.add(id);
            return { id, provider: 'naver', userId, blogId, label, active: item?.active !== false, isDefault: false,
                legacy: existing?.legacy === true, createdAt: existing?.createdAt || new Date().toISOString() };
        });
        const activeCount = connections.filter((connection) => connection.active).length;
        const existingActiveCount = existingCatalog.connections.filter((connection) => connection.active).length;
        const addedConnection = connections.some((connection) => !existingCatalog.connections.some((existing) => existing.id === connection.id));
        const activatedConnection = connections.some((connection) => connection.active
            && existingCatalog.connections.some((existing) => existing.id === connection.id && !existing.active));
        const resolvingDowngradeOverage = existingActiveCount > connectionLimit
            && !addedConnection
            && !activatedConnection
            && activeCount <= existingActiveCount;
        if (activeCount > connectionLimit && !resolvingDowngradeOverage) {
            throw createSettingsValidationError('NAVER_CONNECTION_LIMIT_EXCEEDED', `현재 플랜에서는 네이버 연결을 ${connectionLimit}개까지 활성화할 수 있습니다.`);
        }
        const defaultConnectionId = String(requestBody.defaultConnectionId || '').trim();
        if (defaultConnectionId && !connections.some((connection) => connection.id === defaultConnectionId && connection.active)) {
            throw createSettingsValidationError('NAVER_DEFAULT_CONNECTION_INVALID', '기본 연결은 활성화된 네이버 연결 중에서 선택해 주세요.');
        }
        if (!connections.some((connection) => connection.active)) {
            throw createSettingsValidationError('NAVER_ACTIVE_CONNECTION_REQUIRED', '활성화된 네이버 연결을 하나 이상 선택해 주세요.');
        }
        const selectedDefaultId = defaultConnectionId || connections.find((connection) => connection.active)?.id;
        const normalized = normalizeConnectionCatalog({
            connections: connections.map((connection) => ({ ...connection, isDefault: connection.id === selectedDefaultId })),
            defaultConnectionId: selectedDefaultId
        });
        const { path: writablePath, document } = existingRead;
        document.platforms = document.platforms && typeof document.platforms === 'object' ? document.platforms : {};
        document.platforms.naver = document.platforms.naver && typeof document.platforms.naver === 'object' ? document.platforms.naver : {};
        document.platforms.naver.connections = normalized.connections;
        document.platforms.naver.default_connection_id = normalized.defaultConnectionId;
        const defaultConnection = normalized.connections.find((item) => item.id === normalized.defaultConnectionId);
        document.platforms.naver.user_id = defaultConnection.userId;
        configRepository.write(writablePath, document);
        config.platforms = config.platforms && typeof config.platforms === 'object' ? config.platforms : {};
        config.platforms.naver = document.platforms.naver;
        config.NAVER_ID = defaultConnection.userId;
        config.CONFIG_READY = true;
        config.CONFIG_SOURCE_TYPE = 'json';
        config.CONFIG_SOURCE_PATH = writablePath;
        return { ...normalized, connectionLimit };
    }

    function readWordPressConnectionCatalog(document = {}) {
        const wordpress = document.platforms?.wordpress || {};
        const configured = normalizeConnectionCatalog({
            connections: wordpress.connections,
            defaultConnectionId: wordpress.default_connection_id
        }, 'wordpress');
        if (configured.connections.length) return configured;
        const legacy = createLegacyWordPressConnection(wordpress.url || config.WORDPRESS_URL, wordpress.user_id || config.WORDPRESS_USER_ID);
        return normalizeConnectionCatalog({
            connections: legacy ? [legacy] : [],
            defaultConnectionId: legacy?.id || ''
        }, 'wordpress');
    }

    async function getWordPressConnectionSettings() {
        const { document } = configRepository.read();
        const catalog = readWordPressConnectionCatalog(document);
        const connections = catalog.connections.map((connection) => {
            const appPassword = String(document.platforms?.wordpress?.connections?.find((item) => item.id === connection.id)?.app_password || '')
                || (connection.legacy ? String(document.platforms?.wordpress?.app_password || config.WORDPRESS_APP_PASSWORD || '') : '');
            const verification = getWordPressVerification({ url: connection.siteUrl, userId: connection.userId, appPassword });
            return verification ? {
                ...connection,
                verificationState: verification.status === 'connected' ? 'success' : verification.status === 'failed' ? 'failed' : undefined,
                verificationMessage: verification.message || (verification.status === 'connected' ? '연동 성공' : '확인 실패')
            } : connection;
        });
        return { ...catalog, connections, connectionLimit: Math.max(1, Number(await getWordPressConnectionLimit()) || 1) };
    }

    async function saveWordPressConnectionSettings(requestBody = {}) {
        const connectionLimit = Math.max(1, Number(await getWordPressConnectionLimit()) || 1);
        const existingRead = configRepository.read();
        const existingCatalog = readWordPressConnectionCatalog(existingRead.document);
        const submitted = Array.isArray(requestBody.connections) ? requestBody.connections : [];
        const seen = new Set();
        const connections = submitted.map((item) => {
            const id = normalizeConnectionId(item?.id || '') || `wordpress-${randomUUID()}`;
            if (!/^[a-z0-9][a-z0-9_-]{2,79}$/.test(id)) {
                throw createSettingsValidationError('WORDPRESS_CONNECTION_ID_INVALID', '워드프레스 연결 ID 형식이 올바르지 않습니다.');
            }
            const existing = existingCatalog.connections.find((connection) => connection.id === id);
            const siteUrl = existing ? existing.siteUrl : String(item?.siteUrl || '').trim().replace(/\/+$/, '');
            const userId = String(item?.userId || existing?.userId || '').trim();
            const label = String(item?.label || siteUrl).trim().slice(0, 100);
            const appPassword = String(item?.appPassword || '').trim()
                || String(existingRead.document?.platforms?.wordpress?.connections?.find((entry) => entry.id === id)?.app_password || '')
                || (existing?.legacy ? String(existingRead.document?.platforms?.wordpress?.app_password || config.WORDPRESS_APP_PASSWORD || '') : '');
            if (!siteUrl || !userId || !appPassword) {
                throw createSettingsValidationError('WORDPRESS_CONNECTION_INVALID', '사이트 주소, 사용자 ID와 애플리케이션 비밀번호를 입력해 주세요.');
            }
            try {
                const parsed = new URL(siteUrl);
                if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.search || parsed.hash) throw new Error('invalid');
            } catch (_error) {
                throw createSettingsValidationError('WORDPRESS_URL_INVALID', '올바른 워드프레스 사이트 주소를 입력해 주세요.');
            }
            if (seen.has(id)) throw createSettingsValidationError('WORDPRESS_CONNECTION_DUPLICATE', '중복된 워드프레스 연결이 있습니다.');
            seen.add(id);
            return { id, provider: 'wordpress', siteUrl, userId, label, active: item?.active !== false,
                isDefault: false, legacy: existing?.legacy === true, createdAt: existing?.createdAt || new Date().toISOString(), appPassword };
        });
        const activeCount = connections.filter((connection) => connection.active).length;
        const existingActiveCount = existingCatalog.connections.filter((connection) => connection.active).length;
        const addedConnection = connections.some((connection) => !existingCatalog.connections.some((existing) => existing.id === connection.id));
        const activatedConnection = connections.some((connection) => connection.active
            && existingCatalog.connections.some((existing) => existing.id === connection.id && !existing.active));
        const resolvingDowngradeOverage = existingActiveCount > connectionLimit
            && !addedConnection
            && !activatedConnection
            && activeCount <= existingActiveCount;
        if (activeCount > connectionLimit && !resolvingDowngradeOverage) {
            throw createSettingsValidationError('WORDPRESS_CONNECTION_LIMIT_EXCEEDED', `현재 플랜에서는 워드프레스 연결을 ${connectionLimit}개까지 활성화할 수 있습니다.`);
        }
        const requestedDefaultId = String(requestBody.defaultConnectionId || '').trim();
        if (!connections.some((connection) => connection.active)) {
            throw createSettingsValidationError('WORDPRESS_ACTIVE_CONNECTION_REQUIRED', '활성화된 워드프레스 연결을 하나 이상 선택해 주세요.');
        }
        if (requestedDefaultId && !connections.some((connection) => connection.id === requestedDefaultId && connection.active)) {
            throw createSettingsValidationError('WORDPRESS_DEFAULT_CONNECTION_INVALID', '기본 연결은 활성화된 워드프레스 연결 중에서 선택해 주세요.');
        }
        const defaultConnectionId = requestedDefaultId || connections.find((connection) => connection.active)?.id;
        const normalized = normalizeConnectionCatalog({
            connections: connections.map(({ appPassword, ...connection }) => ({ ...connection, isDefault: connection.id === defaultConnectionId })),
            defaultConnectionId
        }, 'wordpress');
        const secrets = new Map(connections.map((connection) => [connection.id, connection.appPassword]));
        const { path: writablePath, document } = existingRead;
        document.platforms = document.platforms && typeof document.platforms === 'object' ? document.platforms : {};
        document.platforms.wordpress = document.platforms.wordpress && typeof document.platforms.wordpress === 'object' ? document.platforms.wordpress : {};
        document.platforms.wordpress.connections = normalized.connections.map((connection) => ({ ...connection, app_password: secrets.get(connection.id) }));
        document.platforms.wordpress.default_connection_id = normalized.defaultConnectionId;
        const defaultConnection = normalized.connections.find((connection) => connection.id === normalized.defaultConnectionId);
        document.platforms.wordpress.url = defaultConnection.siteUrl;
        document.platforms.wordpress.user_id = defaultConnection.userId;
        document.platforms.wordpress.app_password = secrets.get(defaultConnection.id);
        configRepository.write(writablePath, document);
        config.platforms = config.platforms && typeof config.platforms === 'object' ? config.platforms : {};
        config.platforms.wordpress = document.platforms.wordpress;
        config.WORDPRESS_URL = defaultConnection.siteUrl;
        config.WORDPRESS_USER_ID = defaultConnection.userId;
        config.WORDPRESS_APP_PASSWORD = secrets.get(defaultConnection.id);
        config.CONFIG_READY = true;
        config.CONFIG_SOURCE_TYPE = 'json';
        config.CONFIG_SOURCE_PATH = writablePath;
        return { ...normalized, connectionLimit };
    }

    function getSettings() {
        const filePath = config.CONFIG_SOURCE_PATH || configRepository.resolvePath();
        const major = buildMajorSettings(null, { path: filePath, sourceType: config.CONFIG_SOURCE_TYPE });
        const source = major?.fields || {};
        return { fields: {
            GOOGLE_SHEET_URL: source.GOOGLE_SHEET_URL || '',
            GOOGLE_SHEET_TITLE: String(config.general?.google_sheet_title || ''),
            GOOGLE_SHEET_AUTHORIZED_FILE_ID: String(config.general?.google_sheet_authorized_file_id || ''),
            NAVER_ID: source.NAVER_ID || '',
            WORDPRESS_URL: source.WORDPRESS_URL || '',
            WORDPRESS_USER_ID: source.WORDPRESS_USER_ID || '',
            WORDPRESS_APP_PASSWORD_CONFIGURED: source.WORDPRESS_APP_PASSWORD_CONFIGURED === true
        } };
    }

    function saveSettings(requestBody = {}) {
        const normalized = normalizeCoreConnectionSettings(requestBody);
        const { path: writablePath, document } = configRepository.read();
        const existingWordpressPassword = String(
            document?.platforms?.wordpress?.app_password || config.WORDPRESS_APP_PASSWORD || ''
        ).trim();
        if (normalized.scope === 'wordpress' && !normalized.fields.WORDPRESS_APP_PASSWORD && !existingWordpressPassword) {
            throw createSettingsValidationError('WORDPRESS_CONNECTION_REQUIRED', '사이트 주소, 사용자 ID와 애플리케이션 비밀번호를 모두 입력해 주세요.');
        }

        applyCoreConnectionSettings(document, normalized);
        configRepository.write(writablePath, document);

        const runtimeFields = normalized.scope === 'wordpress' && !normalized.fields.WORDPRESS_APP_PASSWORD
            ? { ...normalized.fields, WORDPRESS_APP_PASSWORD: existingWordpressPassword }
            : normalized.fields;
        Object.assign(config, runtimeFields);
        if (normalized.scope === 'content') {
            config.general = config.general && typeof config.general === 'object' ? config.general : {};
            Object.assign(config.general, {
                google_sheet_url: normalized.fields.GOOGLE_SHEET_URL,
                google_sheet_title: normalized.fields.GOOGLE_SHEET_TITLE || '',
                google_sheet_authorized_file_id: normalized.fields.GOOGLE_SHEET_AUTHORIZED_FILE_ID || ''
            });
        } else if (normalized.scope === 'naver') {
            config.platforms = config.platforms && typeof config.platforms === 'object' ? config.platforms : {};
            config.platforms.naver = config.platforms.naver && typeof config.platforms.naver === 'object' ? config.platforms.naver : {};
            config.platforms.naver.user_id = normalized.fields.NAVER_ID;
        } else if (normalized.scope === 'wordpress') {
            config.platforms = config.platforms && typeof config.platforms === 'object' ? config.platforms : {};
            config.platforms.wordpress = config.platforms.wordpress && typeof config.platforms.wordpress === 'object' ? config.platforms.wordpress : {};
            config.platforms.wordpress.url = normalized.fields.WORDPRESS_URL;
            config.platforms.wordpress.user_id = normalized.fields.WORDPRESS_USER_ID;
            if (normalized.fields.WORDPRESS_APP_PASSWORD) config.platforms.wordpress.app_password = normalized.fields.WORDPRESS_APP_PASSWORD;
        }
        config.CONFIG_READY = true;
        config.CONFIG_SOURCE_TYPE = 'json';
        config.CONFIG_SOURCE_PATH = writablePath;
        config.CONFIG_ERROR_MESSAGE = '';
        const fields = buildMajorSettings(null, { path: writablePath, sourceType: 'json' })?.fields || {};
        const safeFields = { ...fields };
        const appPassword = String(safeFields.WORDPRESS_APP_PASSWORD || '').trim();
        delete safeFields.WORDPRESS_APP_PASSWORD;
        safeFields.WORDPRESS_APP_PASSWORD_CONFIGURED = Boolean(appPassword);
        return { scope: normalized.scope, message: '기본 연결 설정을 저장했습니다.', fields: safeFields };
    }

    return { getSettings, saveSettings, getNaverConnectionSettings, saveNaverConnectionSettings, getWordPressConnectionSettings, saveWordPressConnectionSettings };
}

module.exports = {
    createSettingsCoreConnectionsApplication,
    normalizeCoreConnectionSettings,
    applyCoreConnectionSettings
};

'use strict';

const fsDefault = require('node:fs');
const path = require('node:path');
const { applyPublishingConnectionLimit, getPublishingConnectionLimit } = require('../services/licensing/publishing-connection-limits');
const NaverPublishingDefaults = require('../adapters/naver/publishing-defaults');
const { normalizeConnectionCatalog, resolveConnection, createLegacyNaverConnection } = require('../services/publishing-connections/connection-catalog');
const { getDefaultRuntimePaths } = require('../host/configuration/default-runtime-paths');
const { createNaverPublisherAdapter } = require('../adapters/plugins/naver-publisher');
const { createCorePluginRegistry } = require('./core-plugin-registry');
const { createCorePluginRuntime } = require('./core-plugin-runtime');

function createNaverPublishingSystem(options = {}) {
    const { CONFIG, Logger } = options;
    if (!CONFIG) throw new TypeError('Naver publishing composition requires CONFIG.');
    const defaultRuntimePaths = getDefaultRuntimePaths();
    const registry = options.corePluginRuntime?.registry || options.corePluginRegistry || createCorePluginRegistry();
    const runtime = options.corePluginRuntime || createCorePluginRuntime({ registry });
    if (!registry.has('naver-publisher')) {
        throw new TypeError('Naver publishing requires the naver-publisher Core Plugin.');
    }
    const BrowserLauncher = options.BrowserLauncher || require('../utilities/browser/browser-launcher');
    const AuthSession = options.AuthSession || require('../adapters/naver/auth-session');
    const fs = options.fs || fsDefault;
    function resolveNaverTarget(connectionId = '') {
        const raw = CONFIG.platforms?.naver || {};
        const catalog = normalizeConnectionCatalog({
            connections: raw.connections,
            defaultConnectionId: raw.default_connection_id || raw.defaultConnectionId
        });
        if (catalog.connections.length) return resolveConnection(catalog, connectionId);
        const legacy = createLegacyNaverConnection(CONFIG.NAVER_ID);
        if (!legacy || (connectionId && connectionId !== legacy.id)) {
            const error = new Error('선택한 네이버 연결을 찾을 수 없습니다. 설정을 새로고침해 주세요.');
            error.code = 'PUBLISH_CONNECTION_NOT_FOUND';
            throw error;
        }
        return legacy;
    }
    async function resolveAuthorizedNaverTarget(connectionId = '') {
        const target = resolveNaverTarget(connectionId);
        const raw = CONFIG.platforms?.naver || {};
        const catalog = normalizeConnectionCatalog({
            connections: Array.isArray(raw.connections) && raw.connections.length ? raw.connections : [target],
            defaultConnectionId: raw.default_connection_id || target.id
        });
        const limit = await getPublishingConnectionLimit(options.License, 'naver_blog');
        const effective = applyPublishingConnectionLimit(catalog, limit);
        const connection = effective.connections.find((item) => item.id === target.id);
        if (!connection?.active) {
            throw Object.assign(new Error('플랜 한도로 이 네이버 연결이 일시 중지되었습니다. 활성 연결을 선택해 주세요.'), { code: 'PUBLISH_CONNECTION_LIMIT_PAUSED' });
        }
        return connection;
    }
    function resolveNaverAuthPath(target) {
        const legacyPath = String(CONFIG.AUTH_FILE_PATH || defaultRuntimePaths.AUTH_FILE_PATH).trim();
        if (!target?.id || target.legacy) return legacyPath;
        return path.join(path.dirname(legacyPath), `naver_auth_${target.id}.json`);
    }
    const dependencies = options.pluginDependencies || {};
    const suppliedNaverDependencies = dependencies['naver-publisher'] || {};
    const pluginDependencies = {
        ...dependencies,
        'naver-publisher': {
            getSettings: suppliedNaverDependencies.getSettings || (async (input = {}) => {
                const target = await resolveAuthorizedNaverTarget(input.naverConnectionId);
                const speed = String(CONFIG.TYPING_SPEED || 'NORMAL').trim().toUpperCase();
                const preset = NaverPublishingDefaults.TYPING_PRESETS[speed] || NaverPublishingDefaults.TYPING_PRESETS.NORMAL;
                return {
                    writeUrl: target.legacy === true && target.blogId === String(CONFIG.NAVER_ID || '').trim() && CONFIG.WRITE_URL
                        ? CONFIG.WRITE_URL : `https://blog.naver.com/${target.blogId}/postwrite`,
                    headless: CONFIG.HEADLESS,
                    editorReadyTimeoutMs: 45000,
                    waitUploadMs: CONFIG.WAIT_UPLOAD || NaverPublishingDefaults.WAIT.UPLOAD,
                    typingDelayMs: Math.max(1, Math.round((Number(preset.MIN || 1) + Number(preset.MAX || 1)) / 2)),
                    commandKey: process.platform === 'darwin' ? 'Meta' : 'Control',
                    safeSaveWaitMs: 2000,
                    closeDelaySeconds: Number.parseInt(CONFIG.CLOSE_DELAY_SECONDS, 10) || 10
                };
            }),
            createAuthenticatedNaverSession: suppliedNaverDependencies.createAuthenticatedNaverSession || (async ({ headless, signal, connectionId }) => {
                const target = await resolveAuthorizedNaverTarget(connectionId);
                const authPath = resolveNaverAuthPath(target);
                if (!authPath || !fs.existsSync(authPath)) {
                    const error = new Error('네이버 로그인 세션 파일을 찾을 수 없습니다. 설정에서 다시 로그인해 주세요.');
                    error.code = 'NAVER_SESSION_MISSING';
                    throw error;
                }
                const browser = await BrowserLauncher.launchBrowser({
                    headless: typeof headless === 'boolean' ? headless : CONFIG.HEADLESS,
                    channel: CONFIG.BROWSER_CHANNEL,
                    ...(headless ? { windowSize: { width: 1280, height: 800 } } : {})
                });
                let context;
                let page;
                try {
                    context = await browser.newContext({
                        storageState: authPath,
                        ...(headless ? { viewport: { width: 1280, height: 800 } } : {}),
                        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
                    });
                    page = await context.newPage();
                } catch (error) {
                    try { await browser.close(); } catch (_) { /* Preserve session setup failure. */ }
                    throw error;
                }
                const dialogHandler = async (dialog) => {
                    if (dialog.type() === 'beforeunload') await dialog.accept();
                    else await dialog.dismiss();
                };
                page.on('dialog', dialogHandler);
                try {
                    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'https://blog.naver.com' });
                    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'https://m.blog.naver.com' });
                } catch (error) {
                    Logger?.warn?.(`[Naver Publisher] Clipboard permission setup failed (${String(error?.message || error)})`);
                }
                let closed = false;
                let keepOpen = false;
                const closeBrowser = async () => {
                    if (closed) return;
                    closed = true;
                    if (signal) signal.removeEventListener('abort', onAbort);
                    try { await browser.close(); } catch (_) { /* Browser may already be closed. */ }
                };
                const onAbort = () => { void closeBrowser(); };
                if (signal) {
                    if (signal.aborted) await closeBrowser();
                    else signal.addEventListener('abort', onAbort, { once: true });
                }
                page.once('close', () => { if (keepOpen) void closeBrowser(); });
                return {
                    page,
                    async persistAuthState() {
                        return AuthSession.persistAuthSessionState(context, { authPath });
                    },
                    async close(options = {}) {
                        if (options.keepOpen && !signal?.aborted) {
                            keepOpen = true;
                            page.off('dialog', dialogHandler);
                            return;
                        }
                        await closeBrowser();
                    }
                };
            }),
            logger: suppliedNaverDependencies.logger || Logger
        }
    };
    const { executeOperation } = runtime.ensurePlugins(['naver-publisher'], {
        'naver-publisher': pluginDependencies['naver-publisher']
    });
    const publisher = createNaverPublisherAdapter({ executeOperation });
    return Object.freeze({
        corePluginRegistry: registry,
        corePluginRuntime: runtime,
        pluginHost: runtime.host,
        publisher,
        resolveNaverTarget,
        resolveAuthorizedNaverTarget
    });
}

module.exports = { createNaverPublishingSystem };

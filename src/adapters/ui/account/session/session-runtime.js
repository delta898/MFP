const path = require('node:path');
const fs = require('node:fs');
const { createLegacyNaverConnection } = require('../../../../services/publishing-connections/connection-catalog');

function createUiSessionRuntime(deps = {}) {
    const {
        CONFIG,
        GoogleSheets,
        connectionVerification,
        Logger,
        checkAuthSessionValid,
        peekAuthSessionState,
        clearAuthSession,
        runInteractiveNaverLoginFlow,
        sessionCheckTtlMs = 120000,
        sheetsPreflightTtlMs = 10 * 60 * 1000
    } = deps;

    const naverLoginState = {
        status: 'idle',
        message: '',
        startedAt: null,
        finishedAt: null,
        detectedBy: '',
        error: ''
    };
    const naverConnectionLoginStates = new Map();

    const uiSheetsPreflightState = {
        inFlight: null,
        status: 'idle',
        lastCheckedAt: null,
        lastSuccessAt: null,
        lastError: ''
    };

    function setNaverLoginState(patch = {}) {
        Object.assign(naverLoginState, patch);
    }

    function getNaverLoginState() {
        return { ...naverLoginState };
    }

    function getNaverLoginStatus() {
        const startedAtMs = naverLoginState.startedAt ? new Date(naverLoginState.startedAt).getTime() : null;
        const elapsedSeconds = startedAtMs ? Math.max(0, Math.floor((Date.now() - startedAtMs) / 1000)) : 0;
        return {
            status: naverLoginState.status,
            message: naverLoginState.message,
            startedAt: naverLoginState.startedAt,
            finishedAt: naverLoginState.finishedAt,
            detectedBy: naverLoginState.detectedBy,
            error: naverLoginState.error,
            isRunning: naverLoginState.status === 'running',
            elapsedSeconds
        };
    }

    function getNaverConnectionAuthPath(connectionId) {
        const id = String(connectionId || '').trim();
        if (!/^[a-z0-9][a-z0-9_-]{2,79}$/.test(id)) {
            const error = new Error('네이버 연결 ID를 확인해 주세요.');
            error.code = 'NAVER_CONNECTION_ID_INVALID';
            throw error;
        }
        const connection = CONFIG.platforms?.naver?.connections?.find((item) => item.id === id);
        const legacy = createLegacyNaverConnection(CONFIG.platforms?.naver?.user_id || CONFIG.NAVER_ID);
        if (!connection && legacy?.id === id) return CONFIG.AUTH_FILE_PATH;
        if (!connection) {
            const error = new Error('네이버 연결을 찾을 수 없습니다.');
            error.code = 'PUBLISH_CONNECTION_NOT_FOUND';
            throw error;
        }
        return connection.legacy === true
            ? CONFIG.AUTH_FILE_PATH
            : path.join(path.dirname(CONFIG.AUTH_FILE_PATH), `naver_auth_${id}.json`);
    }

    function getNaverConnectionLoginStatus(connectionId) {
        const id = String(connectionId || '').trim();
        let state = naverConnectionLoginStates.get(id);
        if (!state) {
            try {
                const authPath = getNaverConnectionAuthPath(id);
                state = fs.existsSync(authPath)
                    ? { status: 'unchecked', message: '세션 확인 필요', startedAt: null, finishedAt: null, detectedBy: 'stored', error: '' }
                    : { status: 'idle', message: '로그인 필요', startedAt: null, finishedAt: null, detectedBy: '', error: '' };
            } catch (_error) {
                state = { status: 'idle', message: '로그인 필요', startedAt: null, finishedAt: null, detectedBy: '', error: '' };
            }
        }
        const startedAtMs = state.startedAt ? new Date(state.startedAt).getTime() : null;
        return { ...state, isRunning: state.status === 'running', elapsedSeconds: startedAtMs ? Math.max(0, Math.floor((Date.now() - startedAtMs) / 1000)) : 0 };
    }

    async function checkNaverConnectionSessionForUi(connectionId) {
        const id = String(connectionId || '').trim();
        const current = getNaverConnectionLoginStatus(id);
        if (current.isRunning) return current;
        const result = await checkAuthSessionValid({ connectionId: id, forceRefresh: true, cacheTtlMs: 0 });
        const status = result?.ok === true ? 'success' : result?.reason === 'expired' ? 'expired' : result?.reason === 'missing_auth' ? 'idle' : 'failed';
        const message = status === 'success' ? '로그인 완료' : status === 'expired' ? '로그인 만료' : status === 'idle' ? '로그인 필요' : (result?.message || '로그인 상태 확인 실패');
        const state = { status, message, startedAt: current.startedAt || null, finishedAt: new Date().toISOString(), detectedBy: current.detectedBy || '', error: status === 'failed' ? message : '' };
        naverConnectionLoginStates.set(id, state);
        return { ...state, isRunning: false, elapsedSeconds: 0 };
    }

    async function startNaverConnectionLogin(connectionId) {
        const id = String(connectionId || '').trim();
        const authPath = getNaverConnectionAuthPath(id);
        if (getNaverConnectionLoginStatus(id).isRunning) {
            const error = new Error('이미 로그인 진행 중입니다. 브라우저 창을 확인해 주세요.');
            error.code = 'NAVER_LOGIN_ALREADY_RUNNING';
            throw error;
        }
        naverConnectionLoginStates.set(id, { status: 'running', message: '브라우저 실행 중...', startedAt: new Date().toISOString(), finishedAt: null, detectedBy: '', error: '' });
        Promise.resolve().then(() => runInteractiveNaverLoginFlow({
            timeoutMs: 300000,
            authPath,
            onStateChange: ({ message = '' }) => {
                if (message) naverConnectionLoginStates.set(id, { ...naverConnectionLoginStates.get(id), message });
            }
        })).then(({ detectedBy }) => {
            naverConnectionLoginStates.set(id, { ...naverConnectionLoginStates.get(id), status: 'success', message: '로그인 완료', finishedAt: new Date().toISOString(), detectedBy, error: '' });
        }).catch((error) => {
            naverConnectionLoginStates.set(id, { ...naverConnectionLoginStates.get(id), status: 'failed', message: '로그인 실패', finishedAt: new Date().toISOString(), error: String(error?.message || error) });
        });
        return getNaverConnectionLoginStatus(id);
    }

    async function logoutNaverConnection(connectionId) {
        const id = String(connectionId || '').trim();
        const result = await clearAuthSession({ authPath: getNaverConnectionAuthPath(id) });
        naverConnectionLoginStates.set(id, { status: 'idle', message: '로그아웃됨', startedAt: null, finishedAt: new Date().toISOString(), detectedBy: '', error: '' });
        return result;
    }

    function getUiSheetsPreflightStatus() {
        return {
            status: uiSheetsPreflightState.status,
            lastCheckedAt: uiSheetsPreflightState.lastCheckedAt,
            lastSuccessAt: uiSheetsPreflightState.lastSuccessAt,
            lastError: uiSheetsPreflightState.lastError
        };
    }

    function recordSheetsVerification(spreadsheetId, result = {}) {
        const signature = connectionVerification?.createSignature([spreadsheetId]);
        if (!signature) return null;
        return connectionVerification?.record('sheets', signature, result) || null;
    }

    function shouldUseUiSheetsPreflightCache(force = false) {
        if (force) return false;
        if (!uiSheetsPreflightState.lastSuccessAt) return false;
        const last = new Date(uiSheetsPreflightState.lastSuccessAt).getTime();
        if (!Number.isFinite(last)) return false;
        return (Date.now() - last) < sheetsPreflightTtlMs;
    }

    async function ensureSheetsReadyForUi(options = {}) {
        const force = Boolean(options.force);
        if (!CONFIG?.GOOGLE_SHEET_ID) {
            throw new Error('GOOGLE_SHEET_URL(또는 GOOGLE_SHEET_ID)이 비어 있습니다. 설정에서 먼저 입력해 주세요.');
        }

        if (shouldUseUiSheetsPreflightCache(force)) {
            return {
                ok: true,
                cached: true,
                spreadsheetId: String(CONFIG.GOOGLE_SHEET_ID || '').trim(),
                ...getUiSheetsPreflightStatus()
            };
        }

        if (uiSheetsPreflightState.inFlight) {
            return uiSheetsPreflightState.inFlight;
        }

        uiSheetsPreflightState.status = 'checking';
        uiSheetsPreflightState.lastCheckedAt = new Date().toISOString();
        uiSheetsPreflightState.lastError = '';

        uiSheetsPreflightState.inFlight = (async () => {
            const ensured = await GoogleSheets.ensureAllSheetsExist();
            if (!ensured?.success) {
                throw new Error(ensured?.message || '필수 시트 준비에 실패했습니다.');
            }
            const spreadsheetId = String(ensured?.spreadsheetId || CONFIG.GOOGLE_SHEET_ID || '').trim();
            try {
                recordSheetsVerification(spreadsheetId, { success: true, connected: true });
            } catch (_) { }
            uiSheetsPreflightState.status = 'ready';
            uiSheetsPreflightState.lastSuccessAt = new Date().toISOString();
            uiSheetsPreflightState.lastError = '';
            return {
                ok: true,
                cached: false,
                spreadsheetId,
                ...getUiSheetsPreflightStatus()
            };
        })()
            .catch((e) => {
                uiSheetsPreflightState.status = 'error';
                uiSheetsPreflightState.lastError = String(e?.message || e || 'unknown');
                try {
                    recordSheetsVerification(String(CONFIG.GOOGLE_SHEET_ID || '').trim(), { success: false, connected: false, message: uiSheetsPreflightState.lastError });
                } catch (_) { }
                throw e;
            })
            .finally(() => {
                uiSheetsPreflightState.lastCheckedAt = new Date().toISOString();
                uiSheetsPreflightState.inFlight = null;
            });

        return uiSheetsPreflightState.inFlight;
    }

    async function checkNaverSessionForUi(options = {}) {
        return checkAuthSessionValid({
            cacheTtlMs: sessionCheckTtlMs,
            ...options
        });
    }

    function peekNaverSessionForUi() {
        if (typeof peekAuthSessionState !== 'function') {
            return { ok: false, reason: 'not_checked', checked: false };
        }
        return peekAuthSessionState();
    }

    async function logoutNaverSessionForUi() {
        const result = await clearAuthSession({
            authPath: CONFIG.AUTH_FILE_PATH
        });
        setNaverLoginState({
            status: 'idle',
            message: '로그아웃됨',
            startedAt: null,
            finishedAt: new Date().toISOString(),
            detectedBy: '',
            error: ''
        });
        return result;
    }

    async function runNaverLoginFlowForUi() {
        try {
            Logger.info('🔐 [UI] 네이버 로그인 프로세스 시작');
            setNaverLoginState({
                status: 'running',
                message: '브라우저 실행 중...',
                startedAt: new Date().toISOString(),
                finishedAt: null,
                detectedBy: '',
                error: ''
            });

            const { authPath, detectedBy } = await runInteractiveNaverLoginFlow({
                timeoutMs: 300000,
                authPath: CONFIG.AUTH_FILE_PATH,
                onStateChange: ({ message = '' }) => {
                    if (!message) return;
                    setNaverLoginState({
                        status: 'running',
                        message
                    });
                }
            });
            Logger.info(`✅ [UI] 네이버 로그인 완료 감지 (${detectedBy})`);

            setNaverLoginState({
                status: 'success',
                message: `로그인 완료 및 인증 저장됨 (${authPath})`,
                finishedAt: new Date().toISOString(),
                detectedBy,
                error: ''
            });
        } catch (e) {
            Logger.error(`❌ [UI] 네이버 로그인 실패: ${e.message}`);
            setNaverLoginState({
                status: 'failed',
                message: '로그인 실패',
                finishedAt: new Date().toISOString(),
                error: String(e?.message || 'unknown error')
            });
        }
    }

    return {
        setNaverLoginState,
        getNaverLoginState,
        getNaverLoginStatus,
        ensureSheetsReadyForUi,
        checkNaverSessionForUi,
        peekNaverSessionForUi,
        logoutNaverSessionForUi,
        runNaverLoginFlowForUi,
        getNaverConnectionLoginStatus,
        checkNaverConnectionSessionForUi,
        startNaverConnectionLogin,
        logoutNaverConnection
    };
}

module.exports = {
    createUiSessionRuntime
};

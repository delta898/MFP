const { validateLicenseFeaturePolicy } = require('./feature-policy');
const { validatePublishingConnectionLimits } = require('./publishing-connection-limits');

function createLicenseService(options = {}) {
    const Logger = options.Logger || console;
    const licenseApi = options.licenseApi || null;
    const licenseServiceConfigured = Boolean(licenseApi);
    const getHardwareId = options.getHardwareId;
    const getInitialLicenseKey = options.getInitialLicenseKey || (() => '');
    const persistLicenseKey = options.persistLicenseKey || (() => false);
    if (!licenseApi) Logger.warn('⚠️ 라이선스 서버 설정이 누락되었습니다.');

    function resolveLicenseKey(rawKey) {
        return String(rawKey || '').trim();
    }

    /**
     * Supabase 502 등 HTTP 오류 시 error.message에 HTML 본문이 그대로 담기는 것을 방어한다.
     * HTML 태그를 감지하면 간결한 메시지로 대체하고, 그 외 긴 메시지는 200자로 자른다.
     */
    function sanitizeErrorMessage(msg) {
        const str = String(msg || '').trim();
        if (/<(!DOCTYPE|html|head|body|div|title)/i.test(str)) {
            return 'HTTP 오류 응답 수신 (라이선스 서버 일시 불가)';
        }
        return str.length > 200 ? str.slice(0, 200) + '…' : str;
    }

    function sanitizeDiagnosticMessage(msg, sensitiveValues = []) {
        let value = String(msg || '').trim();
        for (const secret of sensitiveValues) {
            const normalizedSecret = String(secret || '').trim();
            if (normalizedSecret) value = value.split(normalizedSecret).join('[redacted]');
        }
        value = value.replace(/(license(?:[_ -]?key)?|api[_ -]?key|token)\s*[:=]?\s*[A-Za-z0-9._-]{8,}/gi, '$1=[redacted]');
        return sanitizeErrorMessage(value);
    }

    function formatPlanLabel(planCode, planDisplayName) {
        const display = String(planDisplayName || '').trim();
        if (display) return display;
        const code = String(planCode || '').trim();
        return code || '';
    }

    function formatPlanRemaining(planCode, planDisplayName, remaining) {
        const planLabel = formatPlanLabel(planCode, planDisplayName) || 'Unknown plan';
        if (typeof remaining === 'number' && remaining < 0) {
            return `${planLabel} 잔여: 무제한`;
        }
        return `${planLabel} 잔여: ${remaining ?? 'N/A'}회`;
    }

    function buildMessageWithPlan(baseMessage, planCode, planDisplayName) {
        const message = String(baseMessage || '').trim();
        const planLabel = formatPlanLabel(planCode, planDisplayName);
        if (!planLabel) return message;
        if (message.includes('(플랜:')) return message;
        return `${message} (플랜: ${planLabel})`;
    }

    function sanitizeEmail(email) {
        return String(email || '').trim().toLowerCase();
    }

    function isValidEmail(email) {
        return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
    }

    function normalizeOptionalEmail(email) {
        const normalized = sanitizeEmail(email);
        return isValidEmail(normalized) ? normalized : '';
    }

    function normalizeOptionalString(value) {
        return String(value || '').trim();
    }

    async function sendLicenseRegistrationEmail(email, code, ttlSeconds, expiresAt = '') {
        if (!licenseServiceConfigured) {
            return { success: false, message: '라이선스 서버 설정 오류' };
        }

        try {
            const { data, error } = await licenseApi.sendRegistrationCode({ email, code, ttlSeconds, expiresAt });

            if (error) {
                let detail = '';
                let providerStatus = '';
                try {
                    if (error.context) {
                        const cloned = error.context.clone ? error.context.clone() : error.context;
                        const parsed = await cloned.json();
                        if (parsed && typeof parsed === 'object') {
                            providerStatus = parsed.provider_status ? String(parsed.provider_status) : '';
                            const providerStatusLabel = providerStatus ? `status=${providerStatus}` : '';
                            const providerMessage = parsed.provider_response?.message || parsed.message || '';
                            detail = [providerStatusLabel, providerMessage].filter(Boolean).join(' ');
                        }
                    }
                } catch (_e) {
                    // ignore parse failure
                }

                const logMessage = detail
                    ? `❌ 인증 메일 발송 호출 실패: ${error.message} (${detail})`
                    : `❌ 인증 메일 발송 호출 실패: ${error.message}`;
                Logger.error(logMessage);
                return {
                    success: false,
                    message: detail
                        ? `인증 메일 전송에 실패했습니다. (${detail})`
                        : '인증 메일 전송에 실패했습니다. 잠시 후 다시 시도해 주세요.',
                    sendError: detail || error.message || 'Edge Function returned an error',
                    providerStatus
                };
            }

            if (!data || data.success !== true) {
                const providerStatus = data?.provider_status ? String(data.provider_status) : '';
                const providerStatusLabel = providerStatus ? `status=${providerStatus}` : '';
                const providerMessage = data?.provider_response?.message || data?.message || '';
                const detail = [providerStatusLabel, providerMessage].filter(Boolean).join(' ');
                return {
                    success: false,
                    message: detail
                        ? `인증 메일 전송에 실패했습니다. (${detail})`
                        : '인증 메일 전송에 실패했습니다. 잠시 후 다시 시도해 주세요.',
                    sendError: detail || 'Edge Function returned an unsuccessful response',
                    providerStatus
                };
            }

            return {
                success: true,
                providerStatus: data?.provider_status ? String(data.provider_status) : ''
            };
        } catch (e) {
            Logger.error(`❌ 인증 메일 발송 모듈 에러: ${e.message}`);
            return {
                success: false,
                message: '인증 메일 전송 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.',
                sendError: e.message || 'Mail send module error',
                providerStatus: ''
            };
        }
    }

    async function markEmailVerificationSendStatus(email, code, sendResult) {
        if (!licenseServiceConfigured) return;

        const sendStatus = sendResult?.success ? 'sent' : 'failed';
        const sendError = sendStatus === 'failed'
            ? String(sendResult?.sendError || sendResult?.message || '').trim()
            : '';
        const providerStatus = String(sendResult?.providerStatus || '').trim();

        try {
            const { data, error } = await licenseApi.markRegistrationCodeSendStatus({
                p_email: email,
                p_code: code,
                p_send_status: sendStatus,
                p_error: sendError || null,
                p_provider_status: providerStatus || null
            });

            if (error) {
                Logger.warn(`⚠️ 인증 메일 발송 상태 기록 실패: ${sanitizeErrorMessage(error.message)}`);
                return;
            }

            if (!data?.success) {
                Logger.warn(`⚠️ 인증 메일 발송 상태 기록 실패: ${data?.message || 'unknown response'}`);
            }
        } catch (e) {
            Logger.warn(`⚠️ 인증 메일 발송 상태 기록 중 오류: ${e.message}`);
        }
    }

    async function requestEmailVerificationCode(
        email,
        logLabel = '라이선스 등록',
        rpcName = 'request_license_registration'
    ) {
        if (!licenseServiceConfigured) {
            return { success: false, message: '라이선스 서버 설정 오류' };
        }

        Logger.info(`📨 ${logLabel} 인증 코드를 요청합니다...`);
        const { data, error } = await (rpcName === 'request_license_recovery'
            ? licenseApi.requestRecoveryCode(email)
            : licenseApi.requestRegistrationCode(email));

        if (error) {
            Logger.error(`❌ 인증 코드 요청 실패: ${error.message}`);
            return { success: false, message: '인증 코드 요청에 실패했습니다. 잠시 후 다시 시도해 주세요.' };
        }

        if (!data || !data.success) {
            return {
                success: false,
                message: data?.message || '인증 코드 요청에 실패했습니다.'
            };
        }

        const ttlSeconds = Number.isFinite(Number(data.ttl_seconds)) ? parseInt(data.ttl_seconds, 10) : 300;
        const verificationCode = String(data.verification_code || '').trim();
        if (!verificationCode) {
            return {
                success: false,
                message: '인증 코드 생성에 실패했습니다. 잠시 후 다시 시도해 주세요.'
            };
        }

        const mailSent = await sendLicenseRegistrationEmail(email, verificationCode, ttlSeconds, data.expires_at || '');
        await markEmailVerificationSendStatus(email, verificationCode, mailSent);
        if (!mailSent.success) return mailSent;

        return {
            success: true,
            message: data.message || '인증 코드가 발송되었습니다.',
            email,
            verificationCode: process.env.DEBUG ? verificationCode : '',
            ttlSeconds,
            expiresAt: data.expires_at || ''
        };
    }

    let runtimeLicenseKey = '';
    let ensureLicenseInitPromise = null;
    let lastInitFailureAt = 0;
    let lastInitFailureMessage = '';
    let licenseKeyStateLogged = false;
    let lastLicenseStatusLogFingerprint = '';
    const LICENSE_INIT_RETRY_COOLDOWN_MS = 30000;

    /**
     * 라이선스 서버 부하 방지를 위한 메모리 캐시 (10분)
     */
    let lastLicenseStatusCheckedAt = 0;
    let licenseStatusCache = {
        data: null,
        timestamp: 0,
        ttl: 10 * 60 * 1000 // 10분
    };

    function getResolvedLicenseKey() {
        return resolveLicenseKey(runtimeLicenseKey || getInitialLicenseKey());
    }

    function logLicenseKeyState() {
        if (licenseKeyStateLogged) return;
        licenseKeyStateLogged = true;
        const keyPresent = Boolean(getResolvedLicenseKey());
        const diagnostics = typeof options.getLicenseKeyDiagnostics === 'function'
            ? options.getLicenseKeyDiagnostics()
            : (options.licenseKeyDiagnostics || {});
        const source = String(diagnostics?.source || (keyPresent ? 'configured' : 'missing')).trim();
        const localFilePresent = diagnostics?.localFilePresent === true;
        Logger.info(`[License] key state: source=${source}, local_file_present=${localFilePresent}, key_present=${keyPresent}`);
    }

    function logLicenseStatusResult({ success, code = '', message = '', planCode = '' } = {}) {
        const normalizedCode = String(code || (success ? 'LICENSE_ACTIVE' : 'LICENSE_STATUS_FAILED')).trim();
        const hardwareId = getDiagnosticHardwareId();
        const normalizedMessage = sanitizeDiagnosticMessage(message, [getResolvedLicenseKey(), hardwareId]);
        const fingerprint = JSON.stringify([Boolean(success), normalizedCode, normalizedMessage, String(planCode || '')]);
        if (fingerprint === lastLicenseStatusLogFingerprint) return;
        lastLicenseStatusLogFingerprint = fingerprint;
        const line = `[License] status check ${success ? 'succeeded' : 'failed'} (code=${normalizedCode}${planCode ? `, plan=${String(planCode).slice(0, 50)}` : ''}${normalizedMessage ? `, message=${normalizedMessage}` : ''})`;
        if (success) Logger.info(line);
        else Logger.warn(line);
    }

    function getDiagnosticHardwareId() {
        try { return getHardwareId(); } catch (_ignore) { return ''; }
    }

    function persistLicenseKeyFile(licenseKey) {
        try {
            if (options.licenseKeyUsesEnvironmentOverride) return true;
            if (!options.licenseKeyFilePath) {
                Logger.warn('⚠️ 현재 실행 환경의 라이선스 저장 경로를 결정하지 못했습니다.');
                return false;
            }
            return persistLicenseKey(licenseKey) !== false;
        } catch (e) {
            Logger.warn('⚠️ 라이선스 정보를 로컬에 저장하지 못했습니다. 다음 실행에서 다시 인증이 필요할 수 있습니다.');
            return false;
        }
    }

    async function ensureLicenseKey(hwid) {
        logLicenseKeyState();
        const current = getResolvedLicenseKey();
        if (current) {
            runtimeLicenseKey = current;
            lastInitFailureAt = 0;
            lastInitFailureMessage = '';
            return { success: true, licenseKey: current };
        }

        if (!licenseServiceConfigured) {
            return { success: false, message: '라이선스 서버 설정 오류' };
        }

        // UI 폴링 등으로 초기화 요청이 동시에 몰릴 때 중복 RPC/중복 로그를 방지한다.
        if (ensureLicenseInitPromise) {
            return ensureLicenseInitPromise;
        }

        const now = Date.now();
        if (
            lastInitFailureMessage &&
            lastInitFailureAt > 0 &&
            (now - lastInitFailureAt) < LICENSE_INIT_RETRY_COOLDOWN_MS
        ) {
            return { success: false, message: lastInitFailureMessage };
        }

        ensureLicenseInitPromise = (async () => {
            Logger.info(`🔐 라이선스 초기화 중... (local_file_present=${options.licenseKeyDiagnostics?.localFilePresent === true}, key_present=false)`);
            let response;
            try {
                response = await licenseApi.issueTestLicense(hwid);
            } catch (error) {
                const failMessage = '라이선스 인증 준비에 실패했습니다. 잠시 후 다시 시도해 주세요.';
                lastInitFailureAt = Date.now();
                lastInitFailureMessage = failMessage;
                const code = String(error?.code || error?.status || 'LICENSE_INIT_EXCEPTION');
                const message = sanitizeDiagnosticMessage(error?.message, [hwid]);
                Logger.error(`❌ [License] initialization exception (code=${code}${message ? `, message=${message}` : ''})`);
                return { success: false, code, message: failMessage };
            }
            const { data, error } = response || {};
            if (error) {
                const failMessage = '라이선스 인증 준비에 실패했습니다. 잠시 후 다시 시도해 주세요.';
                lastInitFailureAt = Date.now();
                lastInitFailureMessage = failMessage;
                const code = String(error.code || error.status || 'LICENSE_INIT_RPC_FAILED');
                const message = sanitizeDiagnosticMessage(error.message, [hwid]);
                Logger.error(`❌ [License] initialization failed (code=${code}${message ? `, message=${message}` : ''})`);
                return { success: false, code, message: failMessage };
            }

            const issuedKey = String(data?.license_key || '').trim();
            if (!data?.success || !issuedKey) {
                const failMessage = data?.message || '라이선스 인증 준비에 실패했습니다. 잠시 후 다시 시도해 주세요.';
                lastInitFailureAt = Date.now();
                lastInitFailureMessage = failMessage;
                const code = String(data?.code || data?.error_code || 'LICENSE_INIT_REJECTED');
                const message = sanitizeDiagnosticMessage(data?.message, [issuedKey, hwid]);
                Logger.error(`❌ [License] initialization rejected (code=${code}${message ? `, message=${message}` : ''}, license_key_received=${Boolean(issuedKey)})`);
                return { success: false, code, message: failMessage };
            }

            runtimeLicenseKey = issuedKey;
            lastInitFailureAt = 0;
            lastInitFailureMessage = '';
            if (persistLicenseKeyFile(issuedKey)) {
                Logger.info('✅ [License] initialization succeeded (license_key_received=true, persisted=true)');
            } else {
                Logger.warn('⚠️ [License] initialization succeeded (license_key_received=true, persisted=false)');
            }

            return { success: true, licenseKey: issuedKey };
        })();

        try {
            return await ensureLicenseInitPromise;
        } finally {
            ensureLicenseInitPromise = null;
        }
    }

    async function callPublishQuotaRpc(rpcName, operationId, metadata = {}) {
        if (!licenseServiceConfigured) {
            return { success: false, message: '라이선스 서버 설정 오류' };
        }

        const normalizedOperationId = String(operationId || '').trim();
        if (!normalizedOperationId) {
            return { success: false, code: 'INVALID_OPERATION_ID', message: '발행 작업 ID가 비어 있습니다.' };
        }

        try {
            const hwid = getHardwareId();
            const keyReady = await ensureLicenseKey(hwid);
            if (!keyReady.success) return keyReady;

            const { data, error } = await licenseApi.publishQuota(rpcName, {
                p_license_key: keyReady.licenseKey,
                p_hwid: hwid,
                p_operation_id: normalizedOperationId,
                p_metadata: (metadata && typeof metadata === 'object' && !Array.isArray(metadata)) ? metadata : {}
            });

            if (error) {
                Logger.error(`[LicenseQuota] ${rpcName} failed: ${sanitizeErrorMessage(error.message)}`);
                return { success: false, message: '사용량 서버 통신에 실패했습니다. 잠시 후 다시 시도해 주세요.' };
            }

            licenseStatusCache.timestamp = 0;
            return {
                ...(data && typeof data === 'object' ? data : {}),
                success: data?.success === true,
                operationId: data?.operation_id || normalizedOperationId,
                remaining: data?.remaining
            };
        } catch (error) {
            Logger.error(`[LicenseQuota] ${rpcName} error: ${error.message}`);
            return { success: false, message: '사용량 처리 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.' };
        }
    }

    async function callSmartUsageRpc(rpcName, input = {}) {
        if (!licenseServiceConfigured) {
            return { success: false, message: '라이선스 서버 설정 오류' };
        }

        const capability = String(input.capability || '').trim();
        const sessionId = String(input.sessionId || '').trim();
        const operationId = String(input.operationId || '').trim();
        if (!capability || !sessionId || !operationId) {
            return { success: false, code: 'INVALID_SMART_USAGE_INPUT', message: '스마트 기능 사용량 요청 정보가 올바르지 않습니다.' };
        }

        try {
            const hwid = getHardwareId();
            const keyReady = await ensureLicenseKey(hwid);
            if (!keyReady.success) return keyReady;
            const { data, error } = await licenseApi.smartUsage(rpcName, {
                p_license_key: keyReady.licenseKey,
                p_hwid: hwid,
                p_capability: capability,
                p_session_id: sessionId,
                p_operation_id: operationId,
                p_metadata: (input.metadata && typeof input.metadata === 'object' && !Array.isArray(input.metadata)) ? input.metadata : {}
            });
            if (error) {
                Logger.error(`[SmartUsage] ${rpcName} failed: ${sanitizeErrorMessage(error.message)}`);
                return { success: false, message: '스마트 기능 사용량 서버 통신에 실패했습니다. 잠시 후 다시 시도해 주세요.' };
            }

            licenseStatusCache.timestamp = 0;
            return {
                ...(data && typeof data === 'object' ? data : {}),
                success: data?.success === true,
                sessionId: data?.session_id || sessionId,
                operationId: data?.operation_id || operationId,
                usage: data?.usage || null
            };
        } catch (error) {
            Logger.error(`[SmartUsage] ${rpcName} error: ${error.message}`);
            return { success: false, message: '스마트 기능 사용량 처리 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.' };
        }
    }

    async function getSmartUsageStatus() {
        if (!licenseServiceConfigured) {
            return { success: false, message: '라이선스 서버 설정 오류', items: [] };
        }
        try {
            const hwid = getHardwareId();
            const keyReady = await ensureLicenseKey(hwid);
            if (!keyReady.success) return { ...keyReady, items: [] };
            const { data, error } = await licenseApi.getSmartUsageStatus({
                p_license_key: keyReady.licenseKey,
                p_hwid: hwid
            });
            if (error) {
                Logger.error(`[SmartUsage] get_smart_usage_status failed: ${sanitizeErrorMessage(error.message)}`);
                return { success: false, message: '스마트 기능 사용량을 확인하지 못했습니다.', items: [] };
            }
            return {
                ...(data && typeof data === 'object' ? data : {}),
                success: data?.success === true,
                items: Array.isArray(data?.items) ? data.items : []
            };
        } catch (error) {
            Logger.error(`[SmartUsage] get_smart_usage_status error: ${error.message}`);
            return { success: false, message: '스마트 기능 사용량을 확인하지 못했습니다.', items: [] };
        }
    }

    const License = {
        peekLicenseStatus() {
            if (!licenseStatusCache.data) return null;
            return {
                status: licenseStatusCache.data,
                checkedAt: lastLicenseStatusCheckedAt,
                stale: !licenseStatusCache.timestamp || Date.now() - licenseStatusCache.timestamp >= licenseStatusCache.ttl
            };
        },
        /**
         * 라이선스 서버의 인증된 read-only provider가 사용할 실행 컨텍스트입니다.
         * UI 응답이나 일반 domain payload로 전달하지 않습니다.
         */
        resolveAuthenticatedServerContext: async function () {
            if (!licenseServiceConfigured) {
                return { success: false, message: '라이선스 서버 설정 오류' };
            }

            try {
                const hwid = getHardwareId();
                const keyReady = await ensureLicenseKey(hwid);
                if (!keyReady.success) return keyReady;
                return {
                    success: true,
                    licenseKey: keyReady.licenseKey,
                    hwid
                };
            } catch (error) {
                Logger.warn(`[License] 서버 인증 컨텍스트 준비 실패: ${sanitizeErrorMessage(error.message)}`);
                return { success: false, message: '라이선스 인증 정보를 준비하지 못했습니다.' };
            }
        },

        issueTrendsAccessToken: async function () {
            if (!licenseServiceConfigured) {
                return {
                    success: false,
                    code: 'TRENDS_TOKEN_ISSUE_FAILED',
                    message: '라이선스 서버 설정 오류'
                };
            }

            try {
                const hwid = getHardwareId();
                const keyReady = await ensureLicenseKey(hwid);
                if (!keyReady.success) {
                    return {
                        ...keyReady,
                        code: keyReady.code || 'TRENDS_TOKEN_ISSUE_FAILED'
                    };
                }

                const { data, error } = await licenseApi.issueTrendsAccessToken({
                    licenseKey: keyReady.licenseKey,
                    hwid
                });
                if (error) {
                    Logger.warn(`[License] 트렌드 접근 토큰 발급 실패: ${sanitizeErrorMessage(error.message)}`);
                    return {
                        success: false,
                        code: 'TRENDS_TOKEN_ISSUE_FAILED',
                        message: '트렌드 접근 권한을 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.'
                    };
                }
                if (!data?.success || !data?.accessToken || !data?.expiresAt) {
                    return {
                        success: false,
                        code: data?.message === 'license_not_active' ? 'LICENSE_NOT_ACTIVE' : 'TRENDS_TOKEN_ISSUE_FAILED',
                        message: data?.message === 'license_not_active'
                            ? '유효한 라이선스가 필요합니다.'
                            : '트렌드 접근 토큰을 발급하지 못했습니다.'
                    };
                }

                return {
                    success: true,
                    accessToken: String(data.accessToken),
                    expiresAt: String(data.expiresAt)
                };
            } catch (error) {
                Logger.warn(`[License] 트렌드 접근 토큰 발급 오류: ${error.message}`);
                return {
                    success: false,
                    code: 'TRENDS_TOKEN_ISSUE_FAILED',
                    message: '트렌드 접근 권한 확인 중 오류가 발생했습니다.'
                };
            }
        },

        requestLicenseRegistration: async function (email) {
            try {
                const normalizedEmail = sanitizeEmail(email);
                if (!isValidEmail(normalizedEmail)) {
                    return { success: false, message: '유효한 이메일 주소를 입력해 주세요.' };
                }
                return await requestEmailVerificationCode(normalizedEmail, '라이선스 등록');
            } catch (e) {
                Logger.error(`❌ 등록 코드 요청 모듈 에러: ${e.message}`);
                return { success: false, message: '인증 코드 요청 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.' };
            }
        },

        requestLicenseRecovery: async function (email) {
            try {
                const normalizedEmail = sanitizeEmail(email);
                if (!isValidEmail(normalizedEmail)) {
                    return { success: false, message: '유효한 이메일 주소를 입력해 주세요.' };
                }
                return await requestEmailVerificationCode(
                    normalizedEmail,
                    '라이선스 복구',
                    'request_license_recovery'
                );
            } catch (e) {
                Logger.error(`❌ 복구 코드 요청 모듈 에러: ${e.message}`);
                return { success: false, message: '인증 코드 요청 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.' };
            }
        },

        verifyLicenseRegistration: async function (email, code) {
            try {
                if (!licenseServiceConfigured) {
                    return { success: false, message: '라이선스 서버 설정 오류' };
                }

                const normalizedEmail = sanitizeEmail(email);
                const normalizedCode = String(code || '').trim();
                if (!isValidEmail(normalizedEmail)) {
                    return { success: false, message: '유효한 이메일 주소를 입력해 주세요.' };
                }
                if (!normalizedCode) {
                    return { success: false, message: '인증 코드를 입력해 주세요.' };
                }

                const hwid = getHardwareId();
                const keyReady = await ensureLicenseKey(hwid);
                if (!keyReady.success) {
                    return { success: false, message: keyReady.message };
                }
                const resolvedLicenseKey = keyReady.licenseKey;

                Logger.info('🔐 라이선스 등록을 확인합니다...');
                const { data, error } = await licenseApi.verifyRegistration({
                    p_email: normalizedEmail,
                    p_code: normalizedCode,
                    p_hwid: hwid,
                    p_license_key: resolvedLicenseKey
                });

                if (error) {
                    Logger.error(`❌ 라이선스 등록 확인 실패: ${error.message}`);
                    return { success: false, message: '등록 확인에 실패했습니다. 잠시 후 다시 시도해 주세요.' };
                }

                if (!data?.success || !data?.license_key) {
                    return {
                        success: false,
                        message: buildMessageWithPlan(data?.message || '등록 확인에 실패했습니다.', data?.plan_code, data?.plan_display_name),
                        planCode: data?.plan_code,
                        planDisplayName: data?.plan_display_name
                    };
                }

                runtimeLicenseKey = String(data.license_key).trim();
                licenseStatusCache.timestamp = 0; // 캐시 무효화
                const saved = persistLicenseKeyFile(runtimeLicenseKey);
                if (saved) {
                    Logger.info('✅ 라이선스 등록 완료');
                } else {
                    Logger.warn('⚠️ 라이선스 저장이 지연되었지만 이번 실행은 계속 진행합니다.');
                }

                return {
                    success: true,
                    message: data.message || '등록이 완료되었습니다.',
                    planCode: data.plan_code,
                    planDisplayName: data.plan_display_name,
                    remaining: data.remaining,
                    features: (data.features && typeof data.features === 'object') ? data.features : {},
                    licenseKey: runtimeLicenseKey
                };
            } catch (e) {
                Logger.error(`❌ 라이선스 등록 모듈 에러: ${e.message}`);
                return { success: false, message: '등록 처리 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.' };
            }
        },

        verifyLicenseRecovery: async function (email, code) {
            try {
                if (!licenseServiceConfigured) {
                    return { success: false, message: '라이선스 서버 설정 오류' };
                }

                const normalizedEmail = sanitizeEmail(email);
                const normalizedCode = String(code || '').trim();
                if (!isValidEmail(normalizedEmail)) {
                    return { success: false, message: '유효한 이메일 주소를 입력해 주세요.' };
                }
                if (!normalizedCode) {
                    return { success: false, message: '인증 코드를 입력해 주세요.' };
                }

                const hwid = getHardwareId();
                Logger.info('🔐 라이선스 복구를 확인합니다...');
                const { data, error } = await licenseApi.verifyRecovery({
                    p_email: normalizedEmail,
                    p_code: normalizedCode,
                    p_hwid: hwid
                });

                if (error) {
                    Logger.error(`❌ 라이선스 복구 확인 실패: ${error.message}`);
                    return { success: false, message: '복구 확인에 실패했습니다. 잠시 후 다시 시도해 주세요.' };
                }

                if (!data?.success || !data?.license_key) {
                    return {
                        success: false,
                        message: buildMessageWithPlan(data?.message || '복구 확인에 실패했습니다.', data?.plan_code, data?.plan_display_name),
                        planCode: data?.plan_code,
                        planDisplayName: data?.plan_display_name
                    };
                }

                runtimeLicenseKey = String(data.license_key).trim();
                licenseStatusCache.timestamp = 0; // 캐시 무효화
                const saved = persistLicenseKeyFile(runtimeLicenseKey);
                if (saved) {
                    Logger.info('✅ 라이선스 복구 완료');
                } else {
                    Logger.warn('⚠️ 라이선스 저장이 지연되었지만 이번 실행은 계속 진행합니다.');
                }

                return {
                    success: true,
                    message: data.message || '복구가 완료되었습니다.',
                    planCode: data.plan_code,
                    planDisplayName: data.plan_display_name,
                    remaining: data.remaining,
                    features: (data.features && typeof data.features === 'object') ? data.features : {},
                    licenseKey: runtimeLicenseKey
                };
            } catch (e) {
                Logger.error(`❌ 라이선스 복구 모듈 에러: ${e.message}`);
                return { success: false, message: '복구 처리 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.' };
            }
        },

        upgradeLicense: async function (targetPlan = 'free', email = '') {
            try {
                if (!licenseServiceConfigured) {
                    return { success: false, message: '라이선스 서버 설정 오류' };
                }

                const normalizedPlan = String(targetPlan || 'free').trim().toLowerCase();
                const normalizedEmail = sanitizeEmail(email);
                if (normalizedEmail && !isValidEmail(normalizedEmail)) {
                    return { success: false, message: '유효한 이메일 주소를 입력해 주세요.' };
                }

                const hwid = getHardwareId();
                const keyReady = await ensureLicenseKey(hwid);
                if (!keyReady.success) {
                    return { success: false, message: keyReady.message };
                }
                const resolvedLicenseKey = keyReady.licenseKey;

                Logger.info(`📡 라이선스 업그레이드 요청 중... (target: ${normalizedPlan})`);
                const { data, error } = await licenseApi.upgradeLicense({
                    p_license_key: resolvedLicenseKey,
                    p_hwid: hwid,
                    p_target_plan: normalizedPlan,
                    p_email: normalizedEmail || null
                });

                if (error) {
                    Logger.error(`❌ 라이선스 업그레이드 실패: ${error.message}`);
                    return { success: false, message: '업그레이드 요청에 실패했습니다. 잠시 후 다시 시도해 주세요.' };
                }

                if (!data?.success || !data?.license_key) {
                    return {
                        success: false,
                        message: buildMessageWithPlan(data?.message || '업그레이드에 실패했습니다.', data?.plan_code, data?.plan_display_name),
                        planCode: data?.plan_code,
                        planDisplayName: data?.plan_display_name
                    };
                }

                runtimeLicenseKey = String(data.license_key).trim();
                licenseStatusCache.timestamp = 0; // 캐시 무효화
                const saved = persistLicenseKeyFile(runtimeLicenseKey);
                if (!saved) {
                    Logger.warn('⚠️ 라이선스 저장이 지연되었지만 이번 실행은 계속 진행합니다.');
                }

                return {
                    success: true,
                    message: data.message || '업그레이드가 완료되었습니다.',
                    planCode: data.plan_code,
                    planDisplayName: data.plan_display_name,
                    remaining: data.remaining,
                    features: (data.features && typeof data.features === 'object') ? data.features : {},
                    licenseKey: runtimeLicenseKey
                };
            } catch (e) {
                Logger.error(`❌ 라이선스 업그레이드 모듈 에러: ${e.message}`);
                return { success: false, message: '업그레이드 처리 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.' };
            }
        },

        /**
         * 라이선스 사전 검증 (무차감)
         * - 서버 RPC: check_license_status
         * @returns {Promise<{success: boolean, message: string, remaining?: number}>}
         */
        checkLicenseStatus: async function (options = {}) {
            const startTime = Date.now();
            const silent = options.quiet || options.silent;
            if (!silent) Logger.debug('[License] Checking license status...');

            try {
                const quiet = options && options.quiet === true;
                const force = options && options.force === true;

                // 🚀 캐시 체크
                if (!force && licenseStatusCache.data && (Date.now() - licenseStatusCache.timestamp) < licenseStatusCache.ttl) {
                    if (!quiet) {
                        Logger.debug(`[License] Using cached status (${Date.now() - startTime}ms)`);
                    }
                    return licenseStatusCache.data;
                }

                const hwid = getHardwareId();
                const keyReady = await ensureLicenseKey(hwid);
                if (!keyReady.success) {
                    logLicenseStatusResult({ success: false, code: keyReady.code || 'LICENSE_KEY_UNAVAILABLE', message: keyReady.message });
                    return { success: false, message: keyReady.message };
                }
                const resolvedLicenseKey = keyReady.licenseKey;
                if (!quiet) {
                    Logger.debug(`[License] Real-time verification starting... (${Date.now() - startTime}ms)`);
                }

                const { data, error } = await licenseApi.checkStatus({
                        p_license_key: resolvedLicenseKey,
                        p_hwid: hwid
                    });

                const duration = Date.now() - startTime;

                if (error) {
                    const msg = sanitizeErrorMessage(error.message);
                    const code = String(error.code || error.status || 'LICENSE_STATUS_RPC_FAILED');
                    const diagnostic = sanitizeDiagnosticMessage(msg, [resolvedLicenseKey, hwid]);
                    logLicenseStatusResult({ success: false, code, message: diagnostic });
                    Logger.error(`❌ [License] status RPC failed (code=${code}, elapsed=${duration}ms)`);
                    return { success: false, code, message: '라이선스 서버 통신에 실패했습니다. 잠시 후 다시 시도해 주세요.' };
                }

                if (data && data.success) {
                    const featurePolicy = validateLicenseFeaturePolicy(data.features);
                    if (!featurePolicy.success) {
                        Logger.error(`[License] ${featurePolicy.message}`);
                        return {
                            success: false,
                            code: featurePolicy.code,
                            message: featurePolicy.message,
                            remaining: data.remaining,
                            planCode: data.plan_code,
                            planDisplayName: data.plan_display_name,
                            email: normalizeOptionalEmail(data.email),
                            createdAt: data.created_at || '',
                            quotaCycle: normalizeOptionalString(data.quota_cycle),
                            currentPeriodStartAt: normalizeOptionalString(data.current_period_start_at),
                            nextResetAt: normalizeOptionalString(data.next_reset_at),
                            usageLimit: Number.isFinite(Number(data.usage_limit)) ? parseInt(data.usage_limit, 10) : null,
                            usageCount: Number.isFinite(Number(data.usage_count)) ? parseInt(data.usage_count, 10) : null,
                            features: featurePolicy.features,
                            publishingConnectionLimits: validatePublishingConnectionLimits(data.publishing_connection_limits)
                        };
                    }
                    const remainingLabel = formatPlanRemaining(data.plan_code, data.plan_display_name, data.remaining);
                    const result = {
                        success: true,
                        message: data.message,
                        remaining: data.remaining,
                        planCode: data.plan_code,
                        planDisplayName: data.plan_display_name,
                        email: normalizeOptionalEmail(data.email),
                        createdAt: data.created_at || '',
                        quotaCycle: normalizeOptionalString(data.quota_cycle),
                        currentPeriodStartAt: normalizeOptionalString(data.current_period_start_at),
                        nextResetAt: normalizeOptionalString(data.next_reset_at),
                        usageLimit: Number.isFinite(Number(data.usage_limit)) ? parseInt(data.usage_limit, 10) : null,
                        usageCount: Number.isFinite(Number(data.usage_count)) ? parseInt(data.usage_count, 10) : null,
                        features: featurePolicy.features,
                        publishingConnectionLimits: validatePublishingConnectionLimits(data.publishing_connection_limits)
                    };

                    logLicenseStatusResult({ success: true, code: data.code || 'LICENSE_ACTIVE', message: data.message, planCode: data.plan_code });

                    // 🚀 캐시 업데이트
                    licenseStatusCache.data = result;
                    licenseStatusCache.timestamp = Date.now();
                    lastLicenseStatusCheckedAt = licenseStatusCache.timestamp;

                    if (!quiet) {
                        Logger.debug(`✅ [License] 사전 검증 통과: ${remainingLabel} (${duration}ms)`);
                    }
                    return result;
                }

                const failureCode = String(data?.code || data?.error_code || 'LICENSE_STATUS_REJECTED');
                logLicenseStatusResult({ success: false, code: failureCode, message: data?.message, planCode: data?.plan_code });
                Logger.debug(`[License] Pre-verification failed (${duration}ms)`);
                return {
                    success: false,
                    code: failureCode,
                    message: buildMessageWithPlan(data?.message || '라이선스 사전 검증 실패', data?.plan_code, data?.plan_display_name),
                    remaining: data?.remaining,
                    planCode: data?.plan_code,
                    planDisplayName: data?.plan_display_name,
                    email: normalizeOptionalEmail(data?.email),
                    createdAt: data?.created_at || '',
                    quotaCycle: normalizeOptionalString(data?.quota_cycle),
                    currentPeriodStartAt: normalizeOptionalString(data?.current_period_start_at),
                    nextResetAt: normalizeOptionalString(data?.next_reset_at),
                    usageLimit: Number.isFinite(Number(data?.usage_limit)) ? parseInt(data.usage_limit, 10) : null,
                    usageCount: Number.isFinite(Number(data?.usage_count)) ? parseInt(data.usage_count, 10) : null,
                    features: (data?.features && typeof data.features === 'object') ? data.features : {},
                    publishingConnectionLimits: validatePublishingConnectionLimits(data?.publishing_connection_limits)
                };
            } catch (e) {
                const code = String(e?.code || 'LICENSE_STATUS_EXCEPTION');
                const message = sanitizeDiagnosticMessage(e?.message, [getResolvedLicenseKey(), getDiagnosticHardwareId()]);
                logLicenseStatusResult({ success: false, code, message });
                Logger.error(`❌ [License] status check exception (code=${code}, elapsed=${Date.now() - startTime}ms)`);
                return { success: false, code, message: '라이선스 확인 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.' };
            }
        },

        reservePublishQuota: async function (operationId, metadata = {}) {
            const result = await callPublishQuotaRpc('reserve_publish_quota', operationId, metadata);
            if (!result.success) return result;

            const featurePolicy = validateLicenseFeaturePolicy(result.features);
            if (!featurePolicy.success) {
                return {
                    ...result,
                    success: false,
                    code: featurePolicy.code,
                    message: featurePolicy.message,
                    features: featurePolicy.features
                };
            }
            return { ...result, features: featurePolicy.features };
        },

        commitPublishQuota: async function (operationId, metadata = {}) {
            return callPublishQuotaRpc('commit_publish_quota', operationId, metadata);
        },

        releasePublishQuota: async function (operationId, metadata = {}) {
            return callPublishQuotaRpc('release_publish_quota', operationId, metadata);
        },

        getSmartUsageStatus,

        getSmartUsageScope() {
            return require('node:crypto').createHash('sha256').update(String(getResolvedLicenseKey() || '')).digest('hex');
        },

        reserveSmartUsage: async function (input = {}) {
            return callSmartUsageRpc('reserve_smart_usage', input);
        },

        commitSmartUsage: async function (input = {}) {
            return callSmartUsageRpc('commit_smart_usage', input);
        },

        releaseSmartUsage: async function (input = {}) {
            return callSmartUsageRpc('release_smart_usage', input);
        },

        /**
         * 라이선스 검증 및 사용 처리 (RPC 호출)
         * @returns {Promise<{success: boolean, message: string, remaining?: number}>}
         */
        verifyLicense: async function () {
            try {
                // 1. 설정 검증
                if (!licenseServiceConfigured) {
                    return { success: false, message: '라이선스 서버 설정 오류' };
                }

                // 2. HWID 추출 (기기 고유 ID)
                const hwid = getHardwareId();
                const keyReady = await ensureLicenseKey(hwid);
                if (!keyReady.success) {
                    return { success: false, message: keyReady.message };
                }
                const resolvedLicenseKey = keyReady.licenseKey;

                // 3. 로그 출력
                Logger.info('📡 라이선스 검증 중...');

                // 4. Supabase RPC 호출 (check_and_use_license)
                // 주의: 이 함수가 호출되면 서버에서 카운트가 차감된다고 가정합니다.
                const { data, error } = await licenseApi.verifyLegacy({
                        p_license_key: resolvedLicenseKey,
                        p_hwid: hwid
                    });

                if (error) {
                    // RPC 에러 (예: 함수 없음, 파라미터 오류, 502 응답 등)
                    Logger.error(`❌ 서버 통신 에러: ${sanitizeErrorMessage(error.message)}`);
                    return { success: false, message: '라이선스 서버 통신에 실패했습니다. 잠시 후 다시 시도해 주세요.' };
                }

                // data 구조: { success: true/false, message: '...', remaining: N }
                if (data && data.success) {
                    const featurePolicy = validateLicenseFeaturePolicy(data.features);
                    if (!featurePolicy.success) {
                        Logger.error(`[License] ${featurePolicy.message}`);
                        return {
                            success: false,
                            code: featurePolicy.code,
                            message: featurePolicy.message,
                            remaining: data.remaining,
                            planCode: data.plan_code,
                            planDisplayName: data.plan_display_name,
                            features: featurePolicy.features
                        };
                    }
                    const remainingLabel = formatPlanRemaining(data.plan_code, data.plan_display_name, data.remaining);
                    Logger.info(`✅ 라이선스 승인 (${remainingLabel})`);
                    return {
                        success: true,
                        message: data.message,
                        remaining: data.remaining,
                        planCode: data.plan_code,
                        planDisplayName: data.plan_display_name,
                        features: featurePolicy.features
                    };
                } else {
                    return {
                        success: false,
                        message: buildMessageWithPlan(data?.message || '라이선스 검증 실패', data?.plan_code, data?.plan_display_name),
                        remaining: data?.remaining,
                        planCode: data?.plan_code,
                        planDisplayName: data?.plan_display_name,
                        features: (data?.features && typeof data.features === 'object') ? data.features : {}
                    };
                }

            } catch (e) {
                Logger.error(`❌ 라이선스 모듈 에러: ${e.message}`);
                return { success: false, message: '라이선스 확인 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.' };
            }
        }
    };

    // Concurrent UI reads share the same verification request.
    const checkLicenseStatus = License.checkLicenseStatus;
    const pendingLicenseChecks = new Map();
    License.checkLicenseStatus = function (options = {}) {
        const key = options.force === true ? 'force' : 'normal';
        if (pendingLicenseChecks.has(key)) return pendingLicenseChecks.get(key);
        const pending = checkLicenseStatus.call(License, options)
            .finally(() => pendingLicenseChecks.delete(key));
        pendingLicenseChecks.set(key, pending);
        return pending;
    };

    return License;
}

module.exports = { createLicenseService };

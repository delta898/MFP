'use strict';

const { sortClaudeModels } = require('../../../services/ai/claude-model-order');
const { shouldInvalidateAiModelVerification } = require('../../../services/connection-verification/ai-model-failure-policy');

function createSettingsAiModelError(code, message) {
    return Object.assign(new Error(message), { code });
}

function normalizeAiRoleSettings(requestBody = {}, normalizeChatModelSource) {
    const scope = String(requestBody.scope || '').trim().toLowerCase();
    const values = requestBody.values && typeof requestBody.values === 'object' ? requestBody.values : {};
    if (!['text', 'image', 'chat'].includes(scope)) {
        throw createSettingsAiModelError('AI_ROLE_SCOPE_INVALID', '설정할 AI 역할을 확인해 주세요.');
    }
    const source = scope === 'chat' ? normalizeChatModelSource(values.CHAT_MODEL_SOURCE) : '';
    const prefix = scope === 'text' ? 'TEXT' : (scope === 'image' ? 'IMAGE' : 'CHAT');
    const fields = {
        [`${prefix}_MODEL_PROVIDER`]: String(values.provider || '').trim(),
        [`${prefix}_MODEL_PRESET_CODE`]: String(values.presetCode || '').trim(),
        [`${prefix}_MODEL_NAME`]: String(values.name || '').trim(),
        [`${prefix}_MODEL_BASE_URL`]: String(values.baseUrl || '').trim(),
        [`${prefix}_MODEL_API_KEY`]: String(values.apiKey || '').trim()
    };
    if (scope === 'chat') fields.CHAT_MODEL_SOURCE = source;
    return { scope, source, fields };
}

function redactAiRoleSecretFields(settings = {}) {
    const fields = { ...(settings?.fields || settings || {}) };
    ['TEXT', 'IMAGE', 'CHAT'].forEach((prefix) => {
        const key = `${prefix}_MODEL_API_KEY`;
        fields[`${key}_CONFIGURED`] = Boolean(String(fields[key] || '').trim());
        delete fields[key];
    });
    return { ...(settings?.fields ? settings : {}), fields };
}

function redactAiProviderProfiles(rawProfiles = {}, normalizeStoredModelProfiles, getAiModelCatalog) {
    const profiles = normalizeStoredModelProfiles(rawProfiles, getAiModelCatalog());
    return Object.fromEntries(Object.entries(profiles).map(([role, roleProfiles]) => [
        role,
        Object.fromEntries(Object.entries(roleProfiles).map(([provider, profile]) => [provider, {
            provider: String(profile?.provider || provider),
            code: String(profile?.code || ''),
            name: String(profile?.name || ''),
            base_url: String(profile?.base_url || ''),
            api_key_configured: Boolean(String(profile?.api_key || '').trim())
        }]))
    ]));
}

function createSettingsAiModelsApplication(deps = {}) {
    const {
        config = {},
        configRepository,
        aiGateway,
        codexRuntime,
        antigravityRuntime,
        claudeRuntime,
        getModelCatalog,
        buildMajorSettings,
        modelConfig,
        verification,
        describeConnectionFailure
    } = deps;
    const {
        buildModelSelectionFromFields,
        toStoredModelSelection,
        toStoredChatModelSettings,
        mergeActiveSelectionsIntoProfiles,
        normalizeStoredModelProfiles,
        normalizeChatModelSource
    } = modelConfig;

    function readConfiguredModelFields(filePath) {
        return buildMajorSettings(null, { path: filePath, sourceType: 'json' }).fields || {};
    }

    function apiError(error, status = 400) {
        if (error?.code === 'CONFIG_JSON_INVALID') {
            return Object.assign(new Error(error.message), { code: error.code, status: 409 });
        }
        return Object.assign(new Error(error?.message || 'AI 설정을 처리하지 못했습니다.'), {
            code: error?.code || 'AI_SETTINGS_FAILED', status
        });
    }

    async function getSettings() {
        const gatewayCatalog = typeof aiGateway?.getModelCatalog === 'function'
            ? await aiGateway.getModelCatalog()
            : null;
        const settings = redactAiRoleSecretFields(buildMajorSettings(null, {
            path: config.CONFIG_SOURCE_PATH || configRepository.resolvePath(),
            sourceType: config.CONFIG_SOURCE_TYPE
        }));
        const [codexResults, claudeResults, antigravityResults] = await Promise.all([
            codexRuntime ? Promise.allSettled([codexRuntime.getStatus(), codexRuntime.getVersionStatus(), codexRuntime.getModels(true)]) : [],
            claudeRuntime ? Promise.allSettled([claudeRuntime.getStatus(), claudeRuntime.getModels(), claudeRuntime.getVersionStatus?.()]) : [],
            antigravityRuntime ? Promise.allSettled([antigravityRuntime.getStatus(), antigravityRuntime.getModels(false, 'text'),
                antigravityRuntime.getModels(false, 'image'), antigravityRuntime.getVersionStatus?.()]) : []
        ]);
        const value = (result, fallback) => result?.status === 'fulfilled' && result.value != null ? result.value : fallback;
        const disconnected = { installed: false, connected: false, loginPending: false };
        const codex = { ...value(codexResults[0], disconnected), ...value(codexResults[1], {}) };
        const codexModels = value(codexResults[2], []);
        const claude = { ...value(claudeResults[0], disconnected), ...value(claudeResults[2], {}) };
        const claudeModels = value(claudeResults[1], []);
        const antigravity = { ...value(antigravityResults[0], disconnected), ...value(antigravityResults[3], {}) };
        const antigravityModels = { text: value(antigravityResults[1], []), image: value(antigravityResults[2], []) };
        const catalog = gatewayCatalog || getModelCatalog();
        const aiPresets = { ...catalog, text: [...catalog.text], image: [...catalog.image], providers: { ...(catalog.providers || {}) } };
        // Reorder Anthropic choices within their existing catalog positions.
        for (const kind of ['text', 'image']) {
            const models = sortClaudeModels(aiPresets[kind].filter((item) => item.provider === 'anthropic'));
            let index = 0;
            aiPresets[kind] = aiPresets[kind].map((item) => item.provider === 'anthropic' ? models[index++] : item);
        }
        if (codexRuntime) {
            aiPresets.text = [...aiPresets.text.filter((item) => item.provider !== 'openai-codex'), ...codexModels];
            aiPresets.image = [...aiPresets.image.filter((item) => item.provider !== 'openai-codex'), ...codexModels];
            aiPresets.providers = { ...(aiPresets.providers || {}),
                text: [...(aiPresets.providers?.text || []).filter((item) => (item.id || item) !== 'openai-codex'), { id: 'openai-codex', name: 'OpenAI (Codex)' }],
                image: [...(aiPresets.providers?.image || []).filter((item) => (item.id || item) !== 'openai-codex'), { id: 'openai-codex', name: 'OpenAI (Codex)' }] };
        }
        if (claudeRuntime) {
            aiPresets.text = [...aiPresets.text.filter((item) => item.provider !== 'anthropic-claude-cli'), ...claudeModels];
            aiPresets.providers.text = [...(aiPresets.providers.text || []).filter((item) => (item.id || item) !== 'anthropic-claude-cli'),
                { id: 'anthropic-claude-cli', name: 'Claude CLI' }];
        }
        if (antigravityRuntime) {
            for (const kind of ['text', 'image']) {
                aiPresets[kind] = [...aiPresets[kind].filter((item) => item.provider !== 'google-antigravity'), ...antigravityModels[kind]];
                aiPresets.providers[kind] = [...(aiPresets.providers[kind] || []).filter((item) => (item.id || item) !== 'google-antigravity'),
                    { id: 'google-antigravity', name: 'Google (Antigravity)' }];
            }
        }
        return {
            fields: settings.fields,
            antigravity,
            claude,
            aiPresets,
            codex,
            aiProviderProfiles: redactAiProviderProfiles(config.AI_MODEL_PROFILES, normalizeStoredModelProfiles, getModelCatalog),
            verification: {
                text: { ...verification.get('text', config.TEXT_MODEL_CONFIG), history: verification.history('text') },
                image: { ...verification.get('image', config.IMAGE_MODEL_CONFIG), history: verification.history('image') },
                chat: { ...verification.get('chat', config.CHAT_MODEL_CONFIG), history: verification.history('chat') }
            }
        };
    }

    async function saveRole(requestBody = {}) {
        const normalized = normalizeAiRoleSettings(requestBody, normalizeChatModelSource);
        const { path: writablePath, document } = configRepository.read();
        const current = readConfiguredModelFields(writablePath);
        const fields = { ...current, ...normalized.fields };
        const selectedPrefix = normalized.scope === 'text' ? 'TEXT' : (normalized.scope === 'image' ? 'IMAGE' : 'CHAT');
        const selectedApiKey = `${selectedPrefix}_MODEL_API_KEY`;
        const catalog = getModelCatalog();
        const storedProfiles = normalizeStoredModelProfiles(
            document?.ai_settings?.MODEL_PROFILES || config.AI_MODEL_PROFILES || {}, catalog
        );
        const selectedKind = normalized.scope === 'image' ? 'image' : (normalized.scope === 'chat' ? 'chat' : 'text');
        const candidate = buildModelSelectionFromFields(selectedKind, { ...fields, [selectedApiKey]: '' }, catalog);
        if (['openai-codex', 'google-antigravity', 'anthropic-claude-cli'].includes(candidate.provider)) {
            fields[selectedApiKey] = '';
        } else if (!String(normalized.fields[selectedApiKey] || '').trim()) {
            const activeCandidate = buildModelSelectionFromFields(selectedKind, current, catalog);
            fields[selectedApiKey] = String(
                storedProfiles?.[normalized.scope]?.[candidate.provider]?.api_key
                || (activeCandidate.provider === candidate.provider ? current[selectedApiKey] : '')
                || ''
            ).trim();
        }

        const text = buildModelSelectionFromFields('text', fields, catalog);
        const image = buildModelSelectionFromFields('image', fields, catalog);
        const chatSelection = buildModelSelectionFromFields('chat', fields, catalog);
        const chatSource = normalizeChatModelSource(fields.CHAT_MODEL_SOURCE);
        const selected = normalized.scope === 'text' ? text : (normalized.scope === 'image' ? image : chatSelection);
        if (normalized.scope !== 'chat' || chatSource === 'dedicated') {
            if (!String(selected.code || '').trim()) throw createSettingsAiModelError('AI_MODEL_REQUIRED', '사용할 AI 모델을 선택해 주세요.');
            if (selected.provider === 'anthropic-claude-cli') {
                if (!claudeRuntime) throw createSettingsAiModelError('CLAUDE_CLI_NOT_FOUND', 'Claude CLI를 찾을 수 없습니다.');
                await claudeRuntime.verifyModel(selected.code, selectedKind === 'image' ? 'image' : 'text');
            }
            if (selected.provider === 'google-antigravity') {
                if (!antigravityRuntime) throw createSettingsAiModelError('ANTIGRAVITY_CLI_NOT_FOUND', 'Antigravity CLI를 찾을 수 없습니다.');
                await antigravityRuntime.verifyModel(selected.code, selectedKind === 'image' ? 'image' : 'text');
            }
            if (selected.provider === 'direct' && (!String(selected.name || '').trim() || !String(selected.base_url || '').trim())) {
                throw createSettingsAiModelError('AI_MODEL_DIRECT_CONFIG_REQUIRED', '직접 입력 모델은 모델 이름과 Base URL이 필요합니다.');
            }
        }

        document.ai_settings = document.ai_settings && typeof document.ai_settings === 'object' ? document.ai_settings : {};
        document.ai_settings.TEXT_MODEL = toStoredModelSelection(text, catalog);
        document.ai_settings.IMAGE_MODEL = toStoredModelSelection(image, catalog);
        document.ai_settings.CHAT_MODEL = toStoredChatModelSettings(chatSource, chatSelection, catalog);
        document.ai_settings.MODEL_PROFILES = mergeActiveSelectionsIntoProfiles(
            storedProfiles, { text, image, chat: chatSelection }, catalog
        );
        configRepository.write(writablePath, document);

        config.TEXT_MODEL_CONFIG = text;
        config.IMAGE_MODEL_CONFIG = image;
        config.TEXT_MODEL_API_KEY = text.api_key;
        config.IMAGE_MODEL_API_KEY = image.api_key;
        config.CHAT_MODEL_SOURCE = chatSource;
        config.CHAT_MODEL_SELECTION_CONFIG = chatSelection;
        config.CHAT_MODEL_CONFIG = chatSource === 'writing' ? text : chatSelection;
        config.AI_MODEL_PROFILES = document.ai_settings.MODEL_PROFILES;
        config.CONFIG_READY = true;
        config.CONFIG_SOURCE_TYPE = 'json';
        config.CONFIG_SOURCE_PATH = writablePath;
        config.CONFIG_ERROR_MESSAGE = '';
        return { scope: normalized.scope, ...(await getSettings()) };
    }

    async function testRole(requestBody = {}) {
        const scope = String(requestBody.scope || '').trim().toLowerCase();
        if (!['text', 'image', 'chat'].includes(scope)) {
            throw createSettingsAiModelError('AI_ROLE_SCOPE_INVALID', '확인할 AI 역할을 선택해 주세요.');
        }
        const kind = scope === 'image' ? 'image' : 'text';
        const selectedModel = scope === 'image' ? config.IMAGE_MODEL_CONFIG
            : (scope === 'chat' ? config.CHAT_MODEL_CONFIG : config.TEXT_MODEL_CONFIG);
        try {
            if (selectedModel?.provider === 'anthropic-claude-cli') {
                if (!claudeRuntime) throw createSettingsAiModelError('CLAUDE_CLI_NOT_FOUND', 'Claude CLI를 찾을 수 없습니다.');
                await claudeRuntime.verifyModel(selectedModel.code, kind);
                return { success: true, check_type: 'metadata', generation_performed: false, display_name: selectedModel.name || selectedModel.code };
            }
            if (selectedModel?.provider === 'google-antigravity') {
                if (!antigravityRuntime) throw createSettingsAiModelError('ANTIGRAVITY_CLI_NOT_FOUND', 'Antigravity CLI를 찾을 수 없습니다.');
                await antigravityRuntime.verifyModel(selectedModel.code, kind);
                return { success: true, check_type: 'metadata', generation_performed: false, display_name: selectedModel.name || selectedModel.code };
            }
            if (selectedModel?.provider === 'openai-codex') {
                if (!codexRuntime) throw Object.assign(new Error('Codex CLI runtime is unavailable.'), { code: 'CODEX_CLI_NOT_FOUND' });
                const [status, models] = await Promise.all([codexRuntime.getStatus(), codexRuntime.getModels()]);
                if (!status.connected) throw Object.assign(new Error('ChatGPT 계정을 먼저 연결해 주세요.'), { code: 'CODEX_LOGIN_REQUIRED' });
                if (!models.some((model) => model.code === selectedModel.code)) throw Object.assign(new Error('선택한 모델을 Codex CLI에서 찾을 수 없습니다.'), { code: 'CODEX_MODEL_UNAVAILABLE' });
                try { verification.record(scope, selectedModel, { success: true, connected: true }); } catch (_) { }
                return { connected: true, display_name: selectedModel?.name || selectedModel?.code || 'OpenAI (Codex)' };
            }
            const result = await aiGateway.verifyModelConnection({ kind, modelConfig: selectedModel });
            try {
                const effectiveScope = scope === 'chat' && config.CHAT_MODEL_SOURCE !== 'dedicated' ? 'text' : scope;
                verification.record(effectiveScope, selectedModel, { success: true, connected: true });
            } catch (_) { }
            return { ...result, display_name: selectedModel?.name || selectedModel?.code || 'AI 모델' };
        } catch (error) {
            const invalidated = shouldInvalidateAiModelVerification(error);
            if (invalidated) {
                try {
                    const effectiveScope = scope === 'chat' && config.CHAT_MODEL_SOURCE !== 'dedicated' ? 'text' : scope;
                    verification.record(effectiveScope, selectedModel, { success: false, connected: false, message: '인증, 권한 또는 잔액 확인에 실패했습니다.' });
                } catch (_) { }
            }
            const message = error?.code === 'CODEX_LOGIN_REQUIRED'
                ? 'ChatGPT 계정을 먼저 연결해 주세요.'
                : (error?.code === 'CODEX_MODEL_UNAVAILABLE'
                    ? '선택한 모델을 Codex CLI에서 찾을 수 없습니다. 모델을 다시 선택해 주세요.'
                    : describeConnectionFailure(error));
            throw createSettingsAiModelError(invalidated ? 'AI_MODEL_CREDENTIAL_INVALID' : 'AI_MODEL_CONNECTION_CHECK_FAILED', message);
        }
    }

    async function getCliStatus(runtime) {
        if (!runtime) return { installed: false, connected: false, loginPending: false, versionStatus: 'not_installed' };
        const [status, version] = await Promise.allSettled([runtime.getStatus(true), runtime.getVersionStatus?.()]);
        return {
            ...(status.status === 'fulfilled' ? status.value : { installed: false, connected: false }),
            ...(version.status === 'fulfilled' && version.value ? version.value : { versionStatus: 'check_unavailable' })
        };
    }

    return Object.freeze({ getSettings, saveRole, testRole,
        async getCodexStatus() {
            if (!codexRuntime) return { installed: false, connected: false, loginPending: false, versionStatus: 'not_installed' };
            const [accountStatus, versionStatus] = await Promise.allSettled([codexRuntime.getStatus(), codexRuntime.getVersionStatus()]);
            return {
                ...(accountStatus.status === 'fulfilled' ? accountStatus.value : { installed: false, connected: false, loginPending: false }),
                ...(versionStatus.status === 'fulfilled' ? versionStatus.value : { versionStatus: 'check_unavailable', currentVersion: '', latestVersion: '' })
            };
        },
        startCodexLogin: () => codexRuntime?.startLogin?.(),
        logoutCodex: () => codexRuntime?.logout?.(),
        getClaudeStatus: () => getCliStatus(claudeRuntime),
        startClaudeLogin: () => claudeRuntime?.startLogin?.(),
        logoutClaude: () => claudeRuntime?.logout?.(),
        getAntigravityStatus: () => getCliStatus(antigravityRuntime),
        startAntigravityLogin: () => antigravityRuntime?.startLogin?.(),
        logoutAntigravity: () => antigravityRuntime?.logout?.() });
}

module.exports = {
    createSettingsAiModelsApplication,
    normalizeAiRoleSettings,
    redactAiRoleSecretFields,
    redactAiProviderProfiles
};

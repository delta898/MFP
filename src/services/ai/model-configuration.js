const { normalizeProviderId } = require('./provider-id');

function createModelConfigurationService(metadata = {}) {
    const getAiModelCatalog = metadata.getModelCatalog;
    const findModelDefinition = metadata.findModelDefinition;
    const inferTransport = metadata.inferTransport;
    const providerBaseUrls = metadata.providerBaseUrls || {};
    if (typeof getAiModelCatalog !== 'function'
        || typeof findModelDefinition !== 'function'
        || typeof inferTransport !== 'function') {
        throw new TypeError('AI model configuration requires an injected model metadata port.');
    }

    function normalizeProvider(value) {
        return normalizeProviderId(value, 'google');
    }

    function getProviderDefaultBaseUrl(provider) {
        const normalized = normalizeProvider(provider);
        if (normalized === 'google') return '';
        if (normalized === 'anthropic') return String(providerBaseUrls.anthropic || '');
        if (normalized === 'openai') return String(providerBaseUrls.openai || '');
        if (normalized === 'kie') return String(providerBaseUrls.kie || '');
        return '';
    }

    function trimString(value) {
        return String(value || '').trim();
    }

    function normalizeBaseUrl(value) {
        return trimString(value).replace(/\/+$/, '');
    }

    function deriveModelDisplayName(code) {
        const raw = trimString(code);
        if (!raw) return '';
        const dotted = raw.replace(/-/g, ' ').replace(/\s+/g, ' ').trim();
        return dotted
            .split(' ')
            .map((token) => {
                if (/^\d+(\.\d+)?$/.test(token)) return token;
                if (/^[a-z]+$/i.test(token)) {
                    return token.charAt(0).toUpperCase() + token.slice(1);
                }
                return token;
            })
            .join(' ');
    }

    function findPresetByCode(presets = [], code = '', provider = '') {
        const normalizedCode = trimString(code);
        const normalizedProvider = trimString(provider) ? normalizeProvider(provider) : '';
        if (!normalizedCode) return null;
        return presets.find((item) => {
            if (item.code !== normalizedCode) return false;
            if (!normalizedProvider) return true;
            return item.provider === normalizedProvider;
        }) || null;
    }

    function getDefaultPreset(kind, presets = []) {
        return presets[0] || null;
    }

    function normalizeChatModelSource(value, fallback = 'writing') {
        const normalized = trimString(value).toLowerCase();
        return normalized === 'dedicated' ? 'dedicated' : fallback;
    }

    function normalizeModelSelection(rawConfig = {}, presets = [], fallbackPreset = null, options = {}) {
        const raw = rawConfig && typeof rawConfig === 'object' && !Array.isArray(rawConfig) ? rawConfig : {};
        const legacyApiKey = trimString(options.legacyApiKey);
        const provider = normalizeProvider(raw.provider || fallbackPreset?.provider || 'google');
        const code = trimString(raw.code || raw.name || fallbackPreset?.code);
        const exactPreset = findPresetByCode(presets, code, provider)
            || (['openai-codex', 'google-antigravity', 'anthropic-claude-cli'].includes(provider) ? null : findPresetByCode(presets, code));
        const isDirect = provider === 'direct';

        if (!isDirect) {
            const preset = exactPreset || (!code ? fallbackPreset : null);
            const resolvedProvider = normalizeProvider(preset?.provider || provider);
            const resolvedCode = trimString(preset?.code || code || fallbackPreset?.code);
            const resolvedBaseUrl = normalizeBaseUrl(
                preset?.base_url || raw.base_url || getProviderDefaultBaseUrl(resolvedProvider)
            );
            const apiKey = trimString(raw.api_key) || (resolvedProvider === 'google' ? legacyApiKey : '');
            return {
                provider: resolvedProvider,
                name: trimString(raw.name) || trimString(preset?.name) || deriveModelDisplayName(resolvedCode),
                code: resolvedCode,
                model_ref: trimString(preset?.key || raw.model_ref || `${resolvedProvider}:${resolvedCode}`),
                transport: trimString(preset?.transport || raw.transport || inferTransport(options.kind, resolvedProvider)),
                capabilities: preset?.capabilities && typeof preset.capabilities === 'object'
                    ? { ...preset.capabilities }
                    : {},
                base_url: resolvedBaseUrl,
                api_key: apiKey,
                catalog_status: exactPreset || preset ? 'available' : 'unavailable'
            };
        }

        return {
            provider: 'direct',
            name: trimString(raw.name),
            code,
            model_ref: '',
            transport: inferTransport(options.kind, 'direct'),
            capabilities: {},
            base_url: normalizeBaseUrl(raw.base_url),
            api_key: trimString(raw.api_key)
        };
    }

    function resolveAiModelConfig(structuredConfig = {}, kind = 'text') {
        const presets = getAiModelCatalog();
        const presetList = kind === 'image' ? presets.image : presets.text;
        const fallbackPreset = getDefaultPreset(kind, presetList);
        const key = kind === 'image' ? 'IMAGE_MODEL' : 'TEXT_MODEL';
        const rawObject = structuredConfig?.ai_settings?.[key];
        if (rawObject && typeof rawObject === 'object' && !Array.isArray(rawObject)) {
            return normalizeModelSelection(rawObject, presetList, fallbackPreset, { kind });
        }
        return normalizeModelSelection({}, presetList, fallbackPreset, { kind });
    }

    function buildModelSelectionFromFields(kind = 'text', fields = {}, presets = null) {
        const presetCatalog = presets || getAiModelCatalog();
        const catalogKind = kind === 'image' ? 'image' : 'text';
        const presetList = catalogKind === 'image' ? presetCatalog.image : presetCatalog.text;
        const fallbackPreset = getDefaultPreset(catalogKind, presetList);
        const prefix = kind === 'image'
            ? 'IMAGE_MODEL'
            : (kind === 'chat' ? 'CHAT_MODEL' : 'TEXT_MODEL');
        const provider = normalizeProvider(fields[`${prefix}_PROVIDER`] || fallbackPreset?.provider || 'google');

        if (provider !== 'direct') {
            const code = trimString(fields[`${prefix}_PRESET_CODE`] || fallbackPreset?.code);
            const preset = findPresetByCode(presetList, code, provider)
                || (['openai-codex', 'google-antigravity', 'anthropic-claude-cli'].includes(provider) ? null : findPresetByCode(presetList, code));
            return normalizeModelSelection({
                name: preset?.name || trimString(fields[`${prefix}_NAME`]),
                code: preset?.code || code,
                provider: preset?.provider || provider,
                base_url: preset?.base_url || trimString(fields[`${prefix}_BASE_URL`]),
                api_key: trimString(fields[`${prefix}_API_KEY`])
            }, presetList, fallbackPreset, { kind: catalogKind });
        }

        return normalizeModelSelection({
            name: trimString(fields[`${prefix}_NAME`]),
            code: trimString(fields[`${prefix}_NAME`]),
            provider: 'direct',
            base_url: trimString(fields[`${prefix}_BASE_URL`]),
            api_key: trimString(fields[`${prefix}_API_KEY`])
        }, presetList, fallbackPreset, { kind: catalogKind });
    }

    function resolveChatModelSettings(structuredConfig = {}) {
        const raw = structuredConfig?.ai_settings?.CHAT_MODEL;
        const chat = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
        const legacyBaseUrl = normalizeBaseUrl(chat.base_url);
        const legacyModel = trimString(chat.model);
        const hasLegacySelection = Boolean(legacyBaseUrl && legacyModel);
        const hasCanonicalSource = ['writing', 'dedicated'].includes(trimString(chat.source).toLowerCase());
        const source = hasCanonicalSource
            ? normalizeChatModelSource(chat.source)
            : (hasLegacySelection ? 'dedicated' : 'writing');
        const selectionRaw = chat.selection && typeof chat.selection === 'object' && !Array.isArray(chat.selection)
            ? chat.selection
            : (hasLegacySelection
                ? {
                    provider: 'direct',
                    name: legacyModel,
                    code: legacyModel,
                    base_url: legacyBaseUrl,
                    api_key: trimString(chat.api_key)
                }
                : {});
        const presets = getAiModelCatalog().text;
        const fallbackPreset = getDefaultPreset('text', presets);
        const selection = normalizeModelSelection(selectionRaw, presets, fallbackPreset, { kind: 'text' });
        const resolved = source === 'writing'
            ? resolveAiModelConfig(structuredConfig, 'text')
            : selection;

        return { source, selection, resolved };
    }

    function toStoredChatModelSettings(source, selection = {}, presets = null) {
        return {
            source: normalizeChatModelSource(source),
            selection: toStoredModelSelection(selection, presets)
        };
    }

    function toStoredModelSelection(modelConfig = {}, presets = null) {
        const normalized = modelConfig && typeof modelConfig === 'object' ? modelConfig : {};
        const provider = normalizeProvider(normalized.provider);
        const code = trimString(normalized.code);
        const apiKey = trimString(normalized.api_key);

        if (provider === 'direct') {
            return {
                provider,
                name: trimString(normalized.name),
                code,
                base_url: normalizeBaseUrl(normalized.base_url),
                api_key: apiKey
            };
        }

        const catalog = presets || getAiModelCatalog();
        const allPresets = [...catalog.text, ...catalog.image];
        const knownPreset = findPresetByCode(allPresets, code, provider)
            || (['openai-codex', 'google-antigravity', 'anthropic-claude-cli'].includes(provider) ? null : findModelDefinition('text', provider, code))
            || (['openai-codex', 'google-antigravity', 'anthropic-claude-cli'].includes(provider) ? null : findModelDefinition('image', provider, code));
        if (knownPreset) {
            return {
                provider: knownPreset.provider,
                code: knownPreset.code,
                api_key: apiKey
            };
        }

        return {
            provider,
            name: trimString(normalized.name) || deriveModelDisplayName(code),
            code,
            base_url: normalizeBaseUrl(normalized.base_url || getProviderDefaultBaseUrl(provider)),
            api_key: apiKey
        };
    }

    const MODEL_PROFILE_ROLES = Object.freeze(['text', 'image', 'chat']);

    function getModelProfilePresetList(role, catalog) {
        return role === 'image' ? catalog.image : catalog.text;
    }

    function getAllowedModelProfileProviders(role, catalog) {
        const kind = role === 'image' ? 'image' : 'text';
        return new Set([
            'direct',
            'openai-codex',
            'google-antigravity',
            ...(kind === 'text' ? ['anthropic-claude-cli'] : []),
            ...(Array.isArray(catalog.providers?.[kind])
                ? catalog.providers[kind].map((item) => normalizeProvider(item?.id))
                : []),
            ...getModelProfilePresetList(role, catalog).map((item) => normalizeProvider(item?.provider))
        ].filter(Boolean));
    }

    function normalizeStoredModelProfiles(rawProfiles = {}, presets = null) {
        const source = rawProfiles && typeof rawProfiles === 'object' && !Array.isArray(rawProfiles)
            ? rawProfiles
            : {};
        const catalog = presets || getAiModelCatalog();
        const normalized = { text: {}, image: {}, chat: {} };

        for (const role of MODEL_PROFILE_ROLES) {
            const roleProfiles = source[role] && typeof source[role] === 'object' && !Array.isArray(source[role])
                ? source[role]
                : {};
            const allowedProviders = getAllowedModelProfileProviders(role, catalog);
            for (const [profileKey, rawProfile] of Object.entries(roleProfiles).slice(0, 30)) {
                if (!rawProfile || typeof rawProfile !== 'object' || Array.isArray(rawProfile)) continue;
                const rawProfileKey = trimString(profileKey);
                if (!rawProfileKey) continue;
                const keyProvider = normalizeProvider(rawProfileKey);
                const profileProvider = normalizeProvider(rawProfile.provider || profileKey);
                if (!keyProvider || keyProvider !== profileProvider || !allowedProviders.has(profileProvider)) continue;
                normalized[role][profileProvider] = toStoredModelSelection({
                    ...rawProfile,
                    provider: profileProvider
                }, catalog);
            }
        }
        return normalized;
    }

    function seedModelProfile(profiles, role, selection, presets) {
        if (!selection || typeof selection !== 'object' || Array.isArray(selection)) return;
        const provider = normalizeProvider(selection.provider);
        if (!provider) return;
        const allowedProviders = getAllowedModelProfileProviders(role, presets);
        if (!allowedProviders.has(provider)) return;
        profiles[role][provider] = toStoredModelSelection({ ...selection, provider }, presets);
    }

    function resolveStoredModelProfiles(structuredConfig = {}, options = {}) {
        const presets = options.presets || getAiModelCatalog();
        const profiles = normalizeStoredModelProfiles(
            structuredConfig?.ai_settings?.MODEL_PROFILES,
            presets
        );
        const textSelection = options.textSelection || resolveAiModelConfig(structuredConfig, 'text');
        const imageSelection = options.imageSelection || resolveAiModelConfig(structuredConfig, 'image');
        const chatSelection = options.chatSelection || resolveChatModelSettings(structuredConfig).selection;

        seedModelProfile(profiles, 'text', textSelection, presets);
        seedModelProfile(profiles, 'image', imageSelection, presets);
        seedModelProfile(profiles, 'chat', chatSelection, presets);
        return profiles;
    }

    function mergeActiveSelectionsIntoProfiles(rawProfiles = {}, selections = {}, presets = null) {
        const catalog = presets || getAiModelCatalog();
        const profiles = normalizeStoredModelProfiles(rawProfiles, catalog);
        seedModelProfile(profiles, 'text', selections.text, catalog);
        seedModelProfile(profiles, 'image', selections.image, catalog);
        seedModelProfile(profiles, 'chat', selections.chat, catalog);
        return profiles;
    }

        return Object.freeze({
            deriveModelDisplayName,
            getAiModelCatalog,
            findModelDefinition,
            resolveAiModelConfig,
            resolveChatModelSettings,
            buildModelSelectionFromFields,
            toStoredModelSelection,
            toStoredChatModelSettings,
            normalizeStoredModelProfiles,
            resolveStoredModelProfiles,
            mergeActiveSelectionsIntoProfiles,
            normalizeChatModelSource,
            normalizeBaseUrl,
            getProviderDefaultBaseUrl
        });
}

module.exports = { createModelConfigurationService };

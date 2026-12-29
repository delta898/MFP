'use strict';

function createSelectableAiModelsService(deps = {}) {
    const { CONFIG = {}, modelConfiguration, connectionVerification, codexRuntime, antigravityRuntime, claudeRuntime } = deps;

    async function listModels(kind = 'text', options = {}) {
        const scope = kind === 'image' ? 'image' : 'text';
        const profileMap = modelConfiguration?.resolveStoredModelProfiles?.({
            ai_settings: { MODEL_PROFILES: CONFIG.AI_MODEL_PROFILES || {} }
        }, {
            textSelection: CONFIG.TEXT_MODEL_CONFIG || {},
            imageSelection: CONFIG.IMAGE_MODEL_CONFIG || {}
        }) || { text: {}, image: {} };
        const current = scope === 'image' ? CONFIG.IMAGE_MODEL_CONFIG : CONFIG.TEXT_MODEL_CONFIG;
        const catalog = modelConfiguration?.getAiModelCatalog?.() || { text: [], image: [] };
        const supported = Array.isArray(options.supportedModels) ? new Set(
            options.supportedModels.filter((model) => model?.provider && model?.code)
                .map((model) => `${model.provider}:${model.code}`)
        ) : null;
        const result = [];

        for (const stored of Object.values(profileMap[scope] || {})) {
            const provider = String(stored?.provider || '').trim().toLowerCase();
            const code = String(stored?.code || '').trim();
            if (!provider || !code || ['openai-codex', 'google-antigravity', 'anthropic-claude-cli'].includes(provider)) continue;
            const activeMatch = current?.provider === provider && current?.code === code;
            const profile = {
                ...stored,
                base_url: String(stored.base_url || (activeMatch ? current?.base_url : '')
                    || modelConfiguration?.getProviderDefaultBaseUrl?.(provider) || '').trim()
            };
            const configured = provider === 'direct'
                ? Boolean(profile.base_url)
                : Boolean(String(profile.api_key || '').trim());
            if (!configured || !connectionVerification?.getTrustedAiModelVerification?.(scope, profile)) continue;

            let models = [{ provider, code, name: String(profile.name || code) }];
            if (options.expandProviderCatalog && provider !== 'direct') {
                const providerModels = (catalog[scope] || []).filter((model) => model.provider === provider);
                if (providerModels.length) models = providerModels.map((model) => ({
                    provider,
                    code: String(model.code || ''),
                    name: String(model.name || model.code || '')
                }));
            }
            for (const model of models) {
                if (!model.code) continue;
                if (supported && !supported.has(`${provider}:${model.code}`)) continue;
                result.push(model);
            }
        }

        if (codexRuntime) {
            try {
                const status = await codexRuntime.getStatus();
                if (status?.connected) {
                    const models = await codexRuntime.getModels();
                    result.push(...models.map((model) => ({
                        provider: 'openai-codex',
                        code: String(model.code || ''),
                        name: String(model.name || model.code || '')
                    })).filter((model) => model.code));
                }
            } catch (_error) {
                // Keep verified API models available while Codex discovery is temporarily unavailable.
            }
        }

        if (claudeRuntime && scope === 'text') {
            try { result.push(...await claudeRuntime.getModels()); } catch (_) { }
        }
        if (antigravityRuntime) {
            try {
                const models = await antigravityRuntime.getModels(false, scope);
                // CLI models are discovered lazily and may not yet be in the gateway model cache.
                result.push(...models);
            } catch (_) { /* Keep other providers available. */ }
        }

        const seen = new Set();
        return result.filter((model) => {
            const identity = `${model.provider}:${model.code}`;
            if (seen.has(identity)) return false;
            seen.add(identity);
            return true;
        });
    }

    return Object.freeze({ listModels });
}

module.exports = { createSelectableAiModelsService };

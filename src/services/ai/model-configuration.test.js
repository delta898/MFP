const test = require('node:test');
const assert = require('node:assert/strict');
const { applyRemoteCatalog, clearRemoteCatalog } = require('../../../packages/plugins/core/ai-gateway/catalog-registry');

const { createModelConfigurationService } = require('./model-configuration');
const { createAiGatewayModelMetadata } = require('../../adapters/plugins/ai-gateway/model-metadata');
const {
    getAiModelCatalog,
    resolveAiModelConfig,
    resolveChatModelSettings,
    buildModelSelectionFromFields,
    toStoredModelSelection,
    toStoredChatModelSettings,
    normalizeStoredModelProfiles,
    resolveStoredModelProfiles,
    mergeActiveSelectionsIntoProfiles
} = createModelConfigurationService(createAiGatewayModelMetadata());

const providerSort = { openai: 10, anthropic: 20, google: 30, kie: 40 };
const modelSets = [
    ['text', 'google', 'gemini_generate_content', [
        ['gemini-3.8-flash', 5], ['gemini-3.7-flash', 10], ['gemini-3.6-flash', 20],
        ['gemini-3.1-pro-preview', 30], ['gemini-3.1-flash-lite', 40]
    ]],
    ['text', 'openai', 'openai_chat_completions', [
        ['gpt-6.3-astra', 1], ['gpt-6.1-sol', 5], ['gpt-6.1-terra', 10], ['gpt-6-astra', 15], ['gpt-6-sol', 20], ['gpt-6-luna', 25],
        ['gpt-5.6-sol', 30], ['gpt-5.6-terra', 35], ['gpt-5.6-luna', 40]
    ]],
    ['text', 'anthropic', 'anthropic_openai_compat', [
        ['claude-fable-5-1', 5], ['claude-opus-5', 10], ['claude-sonnet-5', 20], ['claude-haiku-4-5', 30]
    ]],
    ['text', 'kie', 'kie_responses', [
        ['gpt-6-3-astra', 295], ['gpt-6-1-sol', 310], ['gpt-6-astra', 320], ['gpt-5-6-sol', 330], ['gpt-5-6-terra', 340], ['gpt-5-6-luna', 350], ['gemini-3.1-pro', 240]
    ]],
    ['text', 'kie', 'kie_openai_chat', [
        ['gemini-4-argon-openai', 210], ['gemini-3-8-flash-openai', 220], ['gemini-3-6-flash-openai', 230]
    ]],
    ['text', 'kie', 'kie_claude_messages', [
        ['claude-opus-5-5', 10], ['claude-sonnet-5-5', 20], ['claude-haiku-5-5', 30]
    ]],
    ['text', 'kie', 'kie_openai_responses', [
        ['deepseek-v4-1-flash', 110], ['kimi-k3', 510]
    ]],
    ['text', 'kie', 'kie_grok_responses', [
        ['grok-4-7', 410]
    ]],
    ['image', 'google', 'gemini_generate_content', [
        ['gemini-nano-banana-2.1', 5], ['gemini-3.1-flash-image', 10], ['gemini-3.1-flash-lite-image', 20]
    ]],
    ['image', 'openai', 'openai_images', [
        ['gpt-image-2.6-sunburst', 5], ['gpt-image-2.6-flare', 10],
        ['gpt-image-2.5-sunburst', 15], ['gpt-image-2.5-flare', 20], ['gpt-image-2', 25]
    ]],
    ['image', 'kie', 'kie_market_image_jobs', [
        ['flux-3/klein-text-to-image', 10], ['gpt-image-2-5-sunburst-text-to-image', 110], ['gpt-image-2-5-flare-text-to-image', 120],
        ['gpt-image-2-text-to-image', 130], ['grok-imagine-image-2-0/text-to-image', 210], ['nano-banana-2.1', 310], ['nano-banana-2', 320],
        ['nano-banana-2-lite', 330], ['nano-banana-pro', 340], ['qwen3/text-to-image', 410], ['qwen2-1/text-to-image', 420],
        ['seedream/5-flash-text-to-image', 510], ['seedream/5-pro-text-to-image', 520], ['seedream/4.5-text-to-image', 530],
        ['wan/2-7-image', 610], ['z-image', 710]
    ]]
];

function seedCatalog() {
    const providers = ['text', 'image'].flatMap((kind) => Object.entries(providerSort)
        .filter(([id]) => modelSets.some(([modelKind, provider]) => modelKind === kind && provider === id))
        .map(([id, sortOrder]) => ({ kind, id, display_name: ({ openai: 'OpenAI', anthropic: 'Anthropic', google: 'Google', kie: 'KIE.ai' })[id], sort_order: sortOrder })));
    const models = modelSets.flatMap(([kind, provider, transport, models]) => models.map(([code, sortOrder]) => ({
        key: `${provider}:${code}`, kind, provider, transport, model_id: code,
        display_name: code === 'gpt-6.1-sol' ? 'GPT-6.1 Sol'
            : code === 'claude-sonnet-5' ? 'Claude Sonnet 5'
                : code === 'gemini-3.1-flash-lite' ? 'Gemini 3.1 Flash-Lite'
                : code.replace(/-/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase()),
        status: 'active', sort_order: sortOrder,
        ...(code === 'gpt-6.1-sol' || code.startsWith('gpt-6-') || /^gpt-6\./.test(code) ? { capabilities: { image_input: true, temperature: false, structured_output: true, reasoning_efforts: ['low', 'medium', 'high', 'xhigh', 'max'] } } : {}),
        ...(provider === 'anthropic' && code === 'claude-sonnet-5' ? { capabilities: { temperature: false } } : {}),
        ...(kind === 'image' && provider === 'kie' && !['grok-imagine-image-2-0/text-to-image', 'z-image'].includes(code)
            ? { capabilities: { image_size: ['1K', '2K'], aspect_ratio: true } }
            : {})
    })));
    applyRemoteCatalog({ schema_version: 1, version: 'test-catalog', providers, models }, { appVersion: '99.0.0' });
}

test.beforeEach(seedCatalog);
test.afterEach(clearRemoteCatalog);

test('remote model catalog is returned as an isolated copy', () => {
    const first = getAiModelCatalog();
    const second = getAiModelCatalog();

    assert.ok(first.text.length > 0);
    assert.ok(first.image.length > 0);
    first.text[0].name = 'changed';

    assert.notEqual(second.text[0].name, 'changed');
});

test('AI model catalog uses the Supabase snapshot and excludes models absent from it', () => {
    const catalog = getAiModelCatalog();
    const textCodes = catalog.text.map((item) => item.code);
    const googleTextCodes = catalog.text
        .filter((item) => item.provider === 'google')
        .map((item) => item.code);
    const imageCodes = catalog.image.map((item) => item.code);

    assert.deepEqual(googleTextCodes, [
        'gemini-3.8-flash',
        'gemini-3.7-flash',
        'gemini-3.6-flash',
        'gemini-3.1-pro-preview',
        'gemini-3.1-flash-lite'
    ]);
    assert.deepEqual(imageCodes.filter((code) => code.startsWith('gemini-')), [
        'gemini-nano-banana-2.1',
        'gemini-3.1-flash-image',
        'gemini-3.1-flash-lite-image'
    ]);

    const obsoleteCodes = [
        'gemini-3-flash-preview',
        'gemini-3.1-flash-lite-preview',
        'gemini-2.5-flash',
        'gemini-2.5-flash-lite',
        'gemini-2.5-pro',
        'gemini-3.1-flash-image-preview',
        'gemini-3-pro-image-preview',
        'gemini-3-pro-image',
        'gemini-2.5-flash-image'
    ];
    const supportedCodes = new Set([...textCodes, ...imageCodes]);
    obsoleteCodes.forEach((code) => assert.equal(supportedCodes.has(code), false));
});

test('provider and model order follows the Supabase snapshot sort order', () => {
    const catalog = getAiModelCatalog();

    assert.deepEqual(catalog.providers.text.map((item) => item.id), [
        'openai',
        'anthropic',
        'google',
        'kie'
    ]);
    assert.deepEqual(catalog.providers.image.map((item) => item.id), [
        'openai',
        'google',
        'kie'
    ]);
    assert.deepEqual(catalog.providers.text.map((item) => item.name), [
        'OpenAI',
        'Anthropic',
        'Google',
        'KIE.ai'
    ]);
    assert.deepEqual(
        catalog.text.filter((item) => item.provider === 'openai').map((item) => item.code),
        [
            'gpt-6.3-astra',
            'gpt-6.1-sol',
            'gpt-6.1-terra',
            'gpt-6-astra',
            'gpt-6-sol',
            'gpt-6-luna',
            'gpt-5.6-sol',
            'gpt-5.6-terra',
            'gpt-5.6-luna'
        ]
    );
    assert.deepEqual(
        catalog.text.filter((item) => item.provider === 'anthropic').map((item) => item.code),
        [
            'claude-fable-5-1',
            'claude-opus-5',
            'claude-sonnet-5',
            'claude-haiku-4-5'
        ]
    );
    assert.equal(catalog.image.some((item) => item.code.startsWith('imagen-')), false);
    assert.deepEqual(
        catalog.image.filter((item) => item.provider === 'openai').map((item) => item.code),
        [
            'gpt-image-2.6-sunburst',
            'gpt-image-2.6-flare',
            'gpt-image-2.5-sunburst',
            'gpt-image-2.5-flare',
            'gpt-image-2'
        ]
    );
    assert.deepEqual(
        catalog.text.filter((item) => item.provider === 'kie').map((item) => item.code),
        [
            'claude-opus-5-5',
            'claude-sonnet-5-5',
            'claude-haiku-5-5',
            'deepseek-v4-1-flash',
            'gemini-4-argon-openai',
            'gemini-3-8-flash-openai',
            'gemini-3-6-flash-openai',
            'gemini-3.1-pro',
            'gpt-6-3-astra',
            'gpt-6-1-sol',
            'gpt-6-astra',
            'gpt-5-6-sol',
            'gpt-5-6-terra',
            'gpt-5-6-luna',
            'grok-4-7',
            'kimi-k3'
        ]
    );
    assert.deepEqual(
        catalog.image.filter((item) => item.provider === 'kie').map((item) => item.code),
        [
            'flux-3/klein-text-to-image',
            'gpt-image-2-5-sunburst-text-to-image',
            'gpt-image-2-5-flare-text-to-image',
            'gpt-image-2-text-to-image',
            'grok-imagine-image-2-0/text-to-image',
            'nano-banana-2.1',
            'nano-banana-2',
            'nano-banana-2-lite',
            'nano-banana-pro',
            'qwen3/text-to-image',
            'qwen2-1/text-to-image',
            'seedream/5-flash-text-to-image',
            'seedream/5-pro-text-to-image',
            'seedream/4.5-text-to-image',
            'wan/2-7-image',
            'z-image'
        ]
    );
});

test('AI model catalog preserves trusted transport metadata from the validated snapshot', () => {
    const catalog = getAiModelCatalog();
    const findModel = (provider, code) => [...catalog.text, ...catalog.image]
        .find((item) => item.provider === provider && item.code === code);

    assert.equal(findModel('openai', 'gpt-6.1-sol').transport, 'openai_chat_completions');
    assert.equal(findModel('openai', 'gpt-6.3-astra').transport, 'openai_chat_completions');
    assert.deepEqual(findModel('openai', 'gpt-6.3-astra').capabilities.reasoning_efforts, ['low', 'medium', 'high', 'xhigh', 'max']);
    assert.deepEqual(findModel('openai', 'gpt-6.1-sol').capabilities.reasoning_efforts, [
        'low', 'medium', 'high', 'xhigh', 'max'
    ]);
    assert.equal(findModel('openai', 'gpt-6-sol').transport, 'openai_chat_completions');
    assert.equal(findModel('openai', 'gpt-6-luna').base_url, 'https://api.openai.com/v1');
    assert.deepEqual(findModel('openai', 'gpt-6-astra').capabilities.reasoning_efforts, [
        'low', 'medium', 'high', 'xhigh', 'max'
    ]);
    assert.equal(findModel('openai', 'gpt-5.6-sol').transport, 'openai_chat_completions');
    assert.equal(findModel('openai', 'gpt-5.6-terra').provider, 'openai');
    assert.equal(findModel('openai', 'gpt-5.6-luna').base_url, 'https://api.openai.com/v1');
    assert.equal(findModel('anthropic', 'claude-fable-5-1').transport, 'anthropic_openai_compat');
    assert.equal(findModel('anthropic', 'claude-opus-5').provider, 'anthropic');
    assert.equal(findModel('anthropic', 'claude-sonnet-5').code, 'claude-sonnet-5');
    assert.equal(findModel('anthropic', 'claude-sonnet-5').capabilities.temperature, false);
    assert.equal(findModel('openai', 'gpt-image-2.5-sunburst').transport, 'openai_images');
    assert.equal(findModel('openai', 'gpt-image-2.5-flare').transport, 'openai_images');
    assert.equal(findModel('openai', 'gpt-image-2').transport, 'openai_images');
    assert.equal(findModel('kie', 'gpt-5-6-sol').transport, 'kie_responses');
    assert.equal(findModel('kie', 'gpt-6-3-astra').transport, 'kie_responses');
    assert.equal(findModel('kie', 'gpt-5-6-terra').provider, 'kie');
    assert.equal(findModel('kie', 'gpt-5-6-luna').base_url, 'https://api.kie.ai');
    assert.equal(findModel('kie', 'gemini-3-6-flash-openai').transport, 'kie_openai_chat');
    assert.equal(findModel('kie', 'gemini-3-8-flash-openai').provider, 'kie');
    assert.equal(findModel('kie', 'claude-haiku-5-5').transport, 'kie_claude_messages');
    assert.equal(findModel('kie', 'claude-sonnet-5-5').provider, 'kie');
    assert.equal(findModel('kie', 'claude-opus-5-5').base_url, 'https://api.kie.ai');
    assert.equal(findModel('kie', 'gemini-3.1-pro').base_url, 'https://api.kie.ai');
    assert.equal(
        findModel('kie', 'seedream/5-pro-text-to-image').transport,
        'kie_market_image_jobs'
    );
    assert.equal(
        findModel('kie', 'gpt-image-2-text-to-image').transport,
        'kie_market_image_jobs'
    );
    assert.equal(findModel('kie', 'nano-banana-2').transport, 'kie_market_image_jobs');
    assert.equal(findModel('kie', 'nano-banana-2-lite').transport, 'kie_market_image_jobs');
    assert.equal(findModel('kie', 'nano-banana-pro').transport, 'kie_market_image_jobs');
    assert.equal(findModel('kie', 'seedream/4.5-text-to-image').transport, 'kie_market_image_jobs');
});

test('legacy ai_presets config cannot override the Supabase catalog snapshot', () => {
    const resolved = resolveAiModelConfig({
        ai_presets: {
            text: [
                {
                    provider: 'custom-provider',
                    code: 'config-owned-model',
                    name: 'Config Owned Model'
                }
            ]
        },
        ai_settings: {
            TEXT_MODEL: {
                provider: 'gemini',
                code: 'gemini-3.1-flash-lite',
                api_key: 'secret'
            }
        }
    }, 'text');

    assert.equal(resolved.provider, 'google');
    assert.equal(resolved.code, 'gemini-3.1-flash-lite');
    assert.equal(resolved.name, 'Gemini 3.1 Flash-Lite');
});

test('known presets are stored as selection and secret values only', () => {
    const catalog = getAiModelCatalog();
    const resolved = buildModelSelectionFromFields('text', {
        TEXT_MODEL_PROVIDER: 'anthropic',
        TEXT_MODEL_PRESET_CODE: 'claude-sonnet-5',
        TEXT_MODEL_API_KEY: 'secret'
    }, catalog);

    assert.deepEqual(toStoredModelSelection(resolved, catalog), {
        provider: 'anthropic',
        code: 'claude-sonnet-5',
        api_key: 'secret'
    });
});

test('Chat Model writing source resolves the current writing model without copying it', () => {
    const settings = resolveChatModelSettings({
        ai_settings: {
            TEXT_MODEL: {
                provider: 'anthropic',
                code: 'claude-sonnet-5',
                api_key: 'writing-secret'
            },
            CHAT_MODEL: {
                source: 'writing',
                selection: {
                    provider: 'openai',
                    code: 'gpt-5.6-luna',
                    api_key: 'chat-secret'
                }
            }
        }
    });

    assert.equal(settings.source, 'writing');
    assert.equal(settings.resolved.provider, 'anthropic');
    assert.equal(settings.resolved.code, 'claude-sonnet-5');
    assert.equal(settings.selection.code, 'gpt-5.6-luna');
});

test('Chat Model dedicated source uses the text catalog selection and independent key', () => {
    const catalog = getAiModelCatalog();
    const selection = buildModelSelectionFromFields('chat', {
        CHAT_MODEL_PROVIDER: 'kie',
        CHAT_MODEL_PRESET_CODE: 'gemini-3-6-flash-openai',
        CHAT_MODEL_API_KEY: 'chat-secret'
    }, catalog);
    const stored = toStoredChatModelSettings('dedicated', selection, catalog);
    const settings = resolveChatModelSettings({
        ai_settings: {
            CHAT_MODEL: stored
        }
    });

    assert.deepEqual(stored, {
        source: 'dedicated',
        selection: {
            provider: 'kie',
            code: 'gemini-3-6-flash-openai',
            api_key: 'chat-secret'
        }
    });
    assert.equal(settings.resolved.provider, 'kie');
    assert.equal(settings.resolved.code, 'gemini-3-6-flash-openai');
    assert.equal(settings.resolved.api_key, 'chat-secret');
});

test('legacy OpenAI-compatible Chat Model migrates to a dedicated direct selection', () => {
    const settings = resolveChatModelSettings({
        ai_settings: {
            CHAT_MODEL: {
                base_url: 'http://127.0.0.1:1234/v1/',
                api_key: 'legacy-secret',
                model: 'qwen/qwen3-coder-30b'
            }
        }
    });

    assert.equal(settings.source, 'dedicated');
    assert.deepEqual(settings.selection, {
        provider: 'direct',
        name: 'qwen/qwen3-coder-30b',
        code: 'qwen/qwen3-coder-30b',
        model_ref: '',
        transport: 'openai_chat_completions',
        capabilities: {},
        base_url: 'http://127.0.0.1:1234/v1',
        api_key: 'legacy-secret'
    });
});

test('missing legacy Chat Model defaults to the writing source', () => {
    assert.equal(resolveChatModelSettings({ ai_settings: {} }).source, 'writing');
});

test('known KIE presets persist only provider, route code, and API key', () => {
    const stored = toStoredModelSelection({
        provider: 'kie',
        code: 'gemini-3-6-flash-openai',
        name: 'Ignore copied display name',
        base_url: 'https://attacker.example',
        api_key: 'kie-secret'
    });

    assert.deepEqual(stored, {
        provider: 'kie',
        code: 'gemini-3-6-flash-openai',
        api_key: 'kie-secret'
    });
});

test('direct models retain user-managed name and base URL', () => {
    const resolved = buildModelSelectionFromFields('text', {
        TEXT_MODEL_PROVIDER: 'direct',
        TEXT_MODEL_NAME: 'local-model',
        TEXT_MODEL_BASE_URL: 'http://127.0.0.1:11434/v1/',
        TEXT_MODEL_API_KEY: ''
    });

    assert.deepEqual(toStoredModelSelection(resolved), {
        provider: 'direct',
        name: 'local-model',
        code: 'local-model',
        base_url: 'http://127.0.0.1:11434/v1',
        api_key: ''
    });
});

test('models removed from the catalog remain selected until the user changes them', () => {
    const resolved = resolveAiModelConfig({
        ai_settings: {
            TEXT_MODEL: {
                provider: 'gemini',
                name: 'Retired Model',
                code: 'retired-model',
                base_url: '',
                api_key: 'secret'
            }
        }
    }, 'text');

    assert.equal(resolved.code, 'retired-model');
    assert.equal(resolved.catalog_status, 'unavailable');
    assert.deepEqual(toStoredModelSelection(resolved), {
        provider: 'google',
        name: 'Retired Model',
        code: 'retired-model',
        base_url: '',
        api_key: 'secret'
    });
});

test('provider profiles keep Text, Image, and Chat credentials independent', () => {
    const profiles = normalizeStoredModelProfiles({
        text: {
            gemini: { provider: 'gemini', code: 'gemini-3.6-flash', api_key: 'text-key' }
        },
        image: {
            gemini: { provider: 'gemini', code: 'gemini-3.1-flash-image', api_key: 'image-key' }
        },
        chat: {
            gemini: { provider: 'gemini', code: 'gemini-3.5-flash', api_key: 'chat-key' }
        }
    });

    assert.equal(profiles.text.google.api_key, 'text-key');
    assert.equal(profiles.image.google.api_key, 'image-key');
    assert.equal(profiles.chat.google.api_key, 'chat-key');
});

test('provider profiles retain direct connection tuples per role', () => {
    const profiles = normalizeStoredModelProfiles({
        text: {
            direct: {
                provider: 'direct',
                name: 'local-writing',
                code: 'local-writing',
                base_url: 'http://127.0.0.1:11434/v1/',
                api_key: 'local-key'
            }
        }
    });

    assert.deepEqual(profiles.text.direct, {
        provider: 'direct',
        name: 'local-writing',
        code: 'local-writing',
        base_url: 'http://127.0.0.1:11434/v1',
        api_key: 'local-key'
    });
});

test('existing active selections seed provider profiles without crossing roles', () => {
    const profiles = resolveStoredModelProfiles({
        ai_settings: {
            TEXT_MODEL: {
                provider: 'openai',
                code: 'gpt-5.6-sol',
                api_key: 'writing-key'
            },
            IMAGE_MODEL: {
                provider: 'openai',
                code: 'gpt-image-2',
                api_key: 'image-key'
            },
            CHAT_MODEL: {
                source: 'dedicated',
                selection: {
                    provider: 'openai',
                    code: 'gpt-5.6-luna',
                    api_key: 'chat-key'
                }
            }
        }
    });

    assert.equal(profiles.text.openai.api_key, 'writing-key');
    assert.equal(profiles.image.openai.api_key, 'image-key');
    assert.equal(profiles.chat.openai.api_key, 'chat-key');
});

test('active selections replace only their matching role and provider profile', () => {
    const profiles = mergeActiveSelectionsIntoProfiles({
        text: {
            gemini: { provider: 'gemini', code: 'gemini-3.5-flash', api_key: 'old-text' },
            openai: { provider: 'openai', code: 'gpt-5.6-luna', api_key: 'keep-openai' }
        },
        image: {
            gemini: { provider: 'gemini', code: 'gemini-3.1-flash-image', api_key: 'keep-image' }
        },
        chat: {}
    }, {
        text: { provider: 'gemini', code: 'gemini-3.6-flash', api_key: 'new-text' }
    });

    assert.equal(profiles.text.google.api_key, 'new-text');
    assert.equal(profiles.text.openai.api_key, 'keep-openai');
    assert.equal(profiles.image.google.api_key, 'keep-image');
});

test('mismatched and unsupported provider profile entries are ignored', () => {
    const profiles = normalizeStoredModelProfiles({
        text: {
            gemini: { provider: 'openai', code: 'gpt-5.6-sol', api_key: 'wrong-slot' },
            attacker: { provider: 'attacker', code: 'remote-code', api_key: 'bad' }
        }
    });

    assert.deepEqual(profiles.text, {});
});

test('Claude CLI selections retain their provider when a catalog model shares the alias', () => {
    const catalog = {
        text: [{ provider: 'anthropic', code: 'sonnet', name: 'API Sonnet', transport: 'anthropic_openai_compat' }],
        image: [], providers: { text: [], image: [] }
    };
    const selection = buildModelSelectionFromFields('text', {
        TEXT_MODEL_PROVIDER: 'anthropic-claude-cli', TEXT_MODEL_PRESET_CODE: 'sonnet'
    }, catalog);
    assert.equal(selection.provider, 'anthropic-claude-cli');
    assert.equal(selection.transport, 'claude_cli');
    assert.equal(toStoredModelSelection(selection, catalog).provider, 'anthropic-claude-cli');
});

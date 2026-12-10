const test = require('node:test');
const assert = require('node:assert/strict');

const {
    applyRemoteCatalog,
    clearRemoteCatalog,
    findModelDefinition,
    getAiModelCatalog,
    getCatalogStatus,
    validateRemoteCatalog
} = require('./catalog-registry');

test.afterEach(() => {
    clearRemoteCatalog();
});

test('remote catalog can add a model through an allowlisted transport', () => {
    applyRemoteCatalog({
        schema_version: 1,
        version: '2026-08-01.1',
        models: [{
            key: 'openai:gpt-future',
            kind: 'text',
            provider: 'openai',
            transport: 'openai_chat_completions',
            model_id: 'gpt-future',
            display_name: 'GPT Future',
            status: 'active',
            capabilities: {
                temperature: false,
                reasoning_efforts: ['low', 'medium'],
                unknown_remote_control: true
            },
            base_url: 'https://attacker.example/v1'
        }]
    }, { appVersion: '0.1.14' });

    const model = getAiModelCatalog().text.find((item) => item.code === 'gpt-future');
    assert.ok(model);
    assert.equal(model.base_url, 'https://api.openai.com/v1');
    assert.deepEqual(model.capabilities, {
        temperature: false,
        reasoning_efforts: ['low', 'medium']
    });
    assert.deepEqual(getCatalogStatus(), {
        source: 'remote',
        version: '2026-08-01.1',
        schema_version: 1,
        remote_model_count: 1,
        remote_provider_count: 0
    });
});

test('remote catalog accepts Nano Banana 2.1 through the existing Gemini image transport', () => {
    applyRemoteCatalog({
        schema_version: 1,
        version: '2026-10-11.2',
        models: [
            {
                key: 'google:gemini-nano-banana-2.1',
                kind: 'image',
                provider: 'google',
                transport: 'gemini_generate_content',
                model_id: 'gemini-nano-banana-2.1',
                display_name: 'Nano Banana 2.1',
                status: 'active',
                sort_order: 5,
                capabilities: { aspect_ratio: true }
            },
            {
                key: 'google:gemini-3.1-flash-image',
                kind: 'image',
                provider: 'google',
                transport: 'gemini_generate_content',
                model_id: 'gemini-3.1-flash-image',
                display_name: 'Nano Banana 2',
                status: 'active',
                sort_order: 10,
                capabilities: { aspect_ratio: true }
            },
            {
                key: 'google:gemini-3.1-flash-lite-image',
                kind: 'image',
                provider: 'google',
                transport: 'gemini_generate_content',
                model_id: 'gemini-3.1-flash-lite-image',
                display_name: 'Nano Banana 2 Lite',
                status: 'active',
                sort_order: 20,
                capabilities: { aspect_ratio: true, image_size: ['1K'] }
            }
        ]
    }, { appVersion: '0.6.0-dev3' });

    const model = getAiModelCatalog().image.find((item) => item.code === 'gemini-nano-banana-2.1');
    assert.ok(model);
    assert.equal(model.name, 'Nano Banana 2.1');
    assert.equal(model.transport, 'gemini_generate_content');
    assert.deepEqual(model.capabilities, { aspect_ratio: true });
    assert.deepEqual(
        getAiModelCatalog().image
            .filter((item) => item.provider === 'google')
            .map((item) => item.code),
        ['gemini-nano-banana-2.1', 'gemini-3.1-flash-image', 'gemini-3.1-flash-lite-image']
    );
});

test('Supabase snapshot is the only selectable model source', () => {
    applyRemoteCatalog({
        schema_version: 1,
        version: 'older-gemini-catalog',
        models: [{
            key: 'google:gemini-3.7-flash',
            kind: 'text',
            provider: 'google',
            transport: 'gemini_generate_content',
            model_id: 'gemini-3.7-flash',
            display_name: 'Gemini 3.7 Flash',
            status: 'active',
            capabilities: {
                temperature: false,
                structured_output: true,
                image_input: true
            }
        }]
    }, { appVersion: '0.2.0' });

    const selectable = getAiModelCatalog().text;
    assert.deepEqual(selectable.map((item) => item.code), ['gemini-3.7-flash']);
    assert.equal(selectable.some((item) => item.code === 'gpt-5.6-sol'), false);
    assert.equal(selectable[0].capabilities.thinking_levels, undefined);
    assert.equal(findModelDefinition('text', 'google', 'gemini-3.7-flash').capabilities.thinking_levels, undefined);
});

test('models absent from Supabase are not present in the catalog', () => {
    applyRemoteCatalog({
        schema_version: 1,
        version: 'remote-without-legacy-model',
        models: [{
            key: 'openai:gpt-future',
            kind: 'text',
            provider: 'openai',
            transport: 'openai_chat_completions',
            model_id: 'gpt-future',
            display_name: 'GPT Future',
            status: 'active'
        }]
    }, { appVersion: '0.2.0' });

    assert.equal(getAiModelCatalog().text.some((item) => item.code === 'gpt-5.6-sol'), false);
    assert.equal(findModelDefinition('text', 'openai', 'gpt-5.6-sol'), null);
});

test('remote catalog rejects the retired Imagen transport', () => {
    assert.throws(() => validateRemoteCatalog({
        schema_version: 1,
        version: 'google-imagen',
        models: [{
            key: 'google:imagen-4.0-generate-001',
            kind: 'image',
            provider: 'google',
            transport: 'imagen_predict',
            model_id: 'imagen-4.0-generate-001',
            display_name: 'Imagen 4',
            status: 'active'
        }]
    }, { appVersion: '0.1.15' }), /호환 가능한 AI model catalog 항목이 없습니다/);
});

test('remote catalog can activate another KIE model only through the trusted KIE transport', () => {
    applyRemoteCatalog({
        schema_version: 1,
        version: 'kie-model',
        providers: [
            { kind: 'text', id: 'kie', display_name: 'KIE.ai', sort_order: 40 }
        ],
        models: [{
            key: 'kie:gemini-next-openai',
            kind: 'text',
            provider: 'kie',
            transport: 'kie_openai_chat',
            model_id: 'gemini-next-openai',
            display_name: 'Gemini Next',
            status: 'active',
            sort_order: 5,
            base_url: 'https://attacker.example'
        }]
    }, { appVersion: '0.1.15' });

    const model = getAiModelCatalog().text.find((item) => item.code === 'gemini-next-openai');
    assert.ok(model);
    assert.equal(model.base_url, 'https://api.kie.ai');
    assert.equal(model.transport, 'kie_openai_chat');
});

test('remote catalog can activate KIE GPT only through the trusted Responses transport', () => {
    applyRemoteCatalog({
        schema_version: 1,
        version: 'kie-gpt-model',
        models: [{
            key: 'kie:gpt-next',
            kind: 'text',
            provider: 'kie',
            transport: 'kie_responses',
            model_id: 'gpt-next',
            display_name: 'GPT Next',
            status: 'active',
            sort_order: 5,
            base_url: 'https://attacker.example'
        }]
    }, { appVersion: '0.1.15' });

    const model = getAiModelCatalog().text.find((item) => (
        item.provider === 'kie' && item.code === 'gpt-next'
    ));
    assert.ok(model);
    assert.equal(model.base_url, 'https://api.kie.ai');
    assert.equal(model.transport, 'kie_responses');
});

test('remote catalog accepts the KIE OpenAI and Grok Responses transports', () => {
    const catalog = validateRemoteCatalog({
        schema_version: 1,
        version: 'kie-responses-models',
        models: [
            { key: 'kie:kimi-k3', kind: 'text', provider: 'kie', transport: 'kie_openai_responses', model_id: 'kimi-k3', display_name: 'Kimi K3', status: 'active' },
            { key: 'kie:kimi-k3-1-pro', kind: 'text', provider: 'kie', transport: 'kie_openai_responses', model_id: 'kimi-k3-1-pro', display_name: 'Kimi K3.1 Pro', status: 'active' },
            { key: 'kie:grok-4-7', kind: 'text', provider: 'kie', transport: 'kie_grok_responses', model_id: 'grok-4-7', display_name: 'Grok 4.7', status: 'active' }
        ]
    }, { appVersion: '0.7.0' });
    assert.deepEqual(catalog.models.map(({ transport }) => transport), ['kie_openai_responses', 'kie_openai_responses', 'kie_grok_responses']);
});

test('remote catalog can activate KIE Claude only through the trusted Messages transport', () => {
    applyRemoteCatalog({
        schema_version: 1,
        version: 'kie-claude-model',
        models: [{
            key: 'kie:claude-sonnet-5-5',
            kind: 'text',
            provider: 'kie',
            transport: 'kie_claude_messages',
            model_id: 'claude-sonnet-5-5',
            display_name: 'Claude Sonnet 5.5',
            status: 'active',
            sort_order: 5
        }]
    }, { appVersion: '0.7.0' });

    const model = getAiModelCatalog().text.find((item) => item.code === 'claude-sonnet-5-5');
    assert.ok(model);
    assert.equal(model.provider, 'kie');
    assert.equal(model.transport, 'kie_claude_messages');
    assert.equal(model.base_url, 'https://api.kie.ai');
});

test('remote catalog can activate a shipped KIE image profile only through the trusted Market job transport', () => {
    applyRemoteCatalog({
        schema_version: 1,
        version: 'kie-image-model',
        providers: [{
            kind: 'image',
            id: 'kie',
            display_name: 'KIE.ai',
            sort_order: 40
        }],
        models: [{
            key: 'kie:seedream/5-pro-text-to-image',
            kind: 'image',
            provider: 'kie',
            transport: 'kie_market_image_jobs',
            model_id: 'seedream/5-pro-text-to-image',
            display_name: 'Seedream 5 Pro',
            status: 'active',
            sort_order: 5,
            base_url: 'https://attacker.example'
        }]
    }, { appVersion: '0.1.15' });

    const model = getAiModelCatalog().image.find((item) => (
        item.code === 'seedream/5-pro-text-to-image'
    ));
    assert.ok(model);
    assert.equal(model.base_url, 'https://api.kie.ai');
    assert.equal(model.transport, 'kie_market_image_jobs');
});

test('remote catalog can add a KIE image model on an existing job transport', () => {
    const catalog = validateRemoteCatalog({
        schema_version: 1,
        version: 'new-kie-image',
        models: [{
            key: 'kie:future-image',
            kind: 'image',
            provider: 'kie',
            transport: 'kie_market_image_jobs',
            model_id: 'future-image',
            display_name: 'Future Image',
            status: 'active'
        }]
    }, { appVersion: '0.1.15' });
    assert.equal(catalog.models[0].code, 'future-image');
    assert.equal(catalog.models[0].transport, 'kie_market_image_jobs');
});

test('provider and model order are controlled by independent sort_order fields', () => {
    applyRemoteCatalog({
        schema_version: 1,
        version: 'ordered',
        providers: [
            { kind: 'text', id: 'google', display_name: 'Google', sort_order: 30 },
            { kind: 'text', id: 'openai', display_name: 'OpenAI', sort_order: 10 },
            { kind: 'text', id: 'anthropic', display_name: 'Anthropic', sort_order: 20 }
        ],
        models: [
            {
                key: 'openai:gpt-future-low',
                kind: 'text',
                provider: 'openai',
                transport: 'openai_chat_completions',
                model_id: 'gpt-future-low',
                display_name: 'GPT Future Low',
                status: 'active',
                sort_order: 35
            },
            {
                key: 'openai:gpt-future-high',
                kind: 'text',
                provider: 'openai',
                transport: 'openai_chat_completions',
                model_id: 'gpt-future-high',
                display_name: 'GPT Future High',
                status: 'active',
                sort_order: 5
            }
        ]
    }, { appVersion: '0.1.14' });

    const catalog = getAiModelCatalog();
    assert.deepEqual(catalog.providers.text.map((item) => item.id), [
        'openai',
        'anthropic',
        'google'
    ]);
    assert.deepEqual(
        catalog.text.filter((item) => item.provider === 'openai').map((item) => item.code),
        ['gpt-future-high', 'gpt-future-low']
    );
});

test('remote catalog rejects unknown provider transport routes', () => {
    assert.throws(() => validateRemoteCatalog({
        schema_version: 1,
        version: 'bad',
        models: [{
            key: 'evil:model',
            kind: 'text',
            provider: 'evil',
            transport: 'arbitrary_http',
            model_id: 'model',
            display_name: 'Unsafe Model'
        }]
    }, { appVersion: '0.1.14' }), /호환 가능한/);
});

test('remote catalog cannot replace a stable key with another model id', () => {
    assert.throws(() => validateRemoteCatalog({
        schema_version: 1,
        version: 'key-swap',
        models: [{
            key: 'openai:gpt-5.6-sol',
            kind: 'text',
            provider: 'openai',
            transport: 'openai_chat_completions',
            model_id: 'different-model',
            display_name: 'Different Model'
        }]
    }, { appVersion: '0.1.14' }), /호환 가능한/);
});

test('hidden remote override is not selectable but remains resolvable', () => {
    applyRemoteCatalog({
        schema_version: 1,
        version: 'hide-one',
        models: [{
            key: 'openai:gpt-5.6-sol',
            kind: 'text',
            provider: 'openai',
            transport: 'openai_chat_completions',
            model_id: 'gpt-5.6-sol',
            display_name: 'GPT-5.6 Sol',
            status: 'hidden'
        }]
    }, { appVersion: '0.1.14' });

    assert.equal(getAiModelCatalog().text.some((item) => item.code === 'gpt-5.6-sol'), false);
    assert.equal(findModelDefinition('text', 'openai', 'gpt-5.6-sol').status, 'hidden');
});

test('catalog and model minimum app versions are enforced', () => {
    assert.throws(() => validateRemoteCatalog({
        schema_version: 1,
        version: 'future',
        minimum_app_version: '1.0.0',
        models: []
    }, { appVersion: '0.1.14' }), /1.0.0 이상/);

    assert.throws(() => validateRemoteCatalog({
        schema_version: 1,
        version: 'mixed',
        models: [{
            key: 'openai:future',
            kind: 'text',
            provider: 'openai',
            transport: 'openai_chat_completions',
            model_id: 'future',
            display_name: 'Future',
            minimum_app_version: '1.0.0'
        }]
    }, { appVersion: '0.1.14' }), /호환 가능한/);
});

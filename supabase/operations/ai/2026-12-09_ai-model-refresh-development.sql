-- Development catalog refresh: add current Google/KIE models, hide Gemini 4 Argon, and restore version-first GPT ordering.
-- Execute only against BlogGenius Development.

begin;

do $$
declare
    source_row public.ai_model_catalog_versions%rowtype;
    next_payload jsonb;
    next_models jsonb;
    target_version constant text := '2026-12-09-ai-model-refresh-development-4';
    target_minimum_app_version constant text := '0.7.4';
begin
    if exists (select 1 from public.ai_model_catalog_versions where version = target_version) then
        raise exception 'Catalog version % already exists; no rows were changed', target_version;
    end if;

    select * into source_row
      from public.ai_model_catalog_versions
     where status = 'published'
       and channel = 'development'
       and public.ai_catalog_version_tuple(minimum_app_version)
           <= public.ai_catalog_version_tuple(target_minimum_app_version)
     order by published_at desc nulls last, created_at desc
     limit 1;

    if source_row.version is null or jsonb_typeof(source_row.payload->'models') is distinct from 'array' then
        raise exception 'No compatible published Development catalog exists';
    end if;
    if (select count(*) from jsonb_array_elements(source_row.payload->'models') model
         where model->>'key' in ('google:gemini-4-argon', 'google:gemini-4-carbon')) <> 2 then
        raise exception 'Expected direct Google Gemini 4 Argon and Carbon in the Development source catalog';
    end if;
    if (select count(*) from jsonb_array_elements(source_row.payload->'models') model
         where model->>'key' in (
             'openai:gpt-6.2-astra', 'openai:gpt-6.2-sol',
             'openai:gpt-6.1-sol', 'openai:gpt-6.1-terra',
             'openai:gpt-6-astra', 'openai:gpt-6-sol', 'openai:gpt-6-luna',
             'openai:gpt-5.6-sol', 'openai:gpt-5.6-terra', 'openai:gpt-5.6-luna'
         )) <> 10 then
        raise exception 'Expected all ten OpenAI GPT text models in the source catalog';
    end if;
    select jsonb_agg(
        case model->>'key'
            when 'google:gemini-4-argon' then jsonb_set(model, '{status}', '"hidden"'::jsonb, true)
            when 'kie:gemini-4-argon' then jsonb_set(model, '{status}', '"hidden"'::jsonb, true)
            when 'kie:gemini-4-argon-openai' then jsonb_set(model, '{status}', '"hidden"'::jsonb, true)
            when 'google:gemini-4-carbon' then jsonb_set(model, '{sort_order}', '5'::jsonb, true)
            when 'anthropic:claude-opus-5-5' then jsonb_set(model, '{sort_order}', '5'::jsonb, true)
            when 'anthropic:claude-sonnet-5-5' then jsonb_set(model, '{sort_order}', '10'::jsonb, true)
            when 'anthropic:claude-haiku-5-5' then jsonb_set(model, '{sort_order}', '15'::jsonb, true)
            when 'anthropic:claude-fable-5-1' then jsonb_set(model, '{sort_order}', '20'::jsonb, true)
            when 'openai:gpt-image-2.6-sunburst' then jsonb_set(model, '{sort_order}', '5'::jsonb, true)
            when 'openai:gpt-image-2.6-flare' then jsonb_set(model, '{sort_order}', '10'::jsonb, true)
            when 'openai:gpt-image-2.5-sunburst' then jsonb_set(model, '{sort_order}', '15'::jsonb, true)
            when 'openai:gpt-image-2.5-flare' then jsonb_set(model, '{sort_order}', '20'::jsonb, true)
            when 'openai:gpt-image-2' then jsonb_set(model, '{sort_order}', '25'::jsonb, true)
            when 'openai:gpt-6.2-astra' then jsonb_set(model, '{sort_order}', '5'::jsonb, true)
            when 'openai:gpt-6.2-sol' then jsonb_set(model, '{sort_order}', '10'::jsonb, true)
            when 'openai:gpt-6.1-sol' then jsonb_set(model, '{sort_order}', '15'::jsonb, true)
            when 'openai:gpt-6.1-terra' then jsonb_set(model, '{sort_order}', '20'::jsonb, true)
            when 'openai:gpt-6-astra' then jsonb_set(model, '{sort_order}', '25'::jsonb, true)
            when 'openai:gpt-6-sol' then jsonb_set(model, '{sort_order}', '30'::jsonb, true)
            when 'openai:gpt-6-luna' then jsonb_set(model, '{sort_order}', '35'::jsonb, true)
            when 'openai:gpt-5.6-sol' then jsonb_set(model, '{sort_order}', '40'::jsonb, true)
            when 'openai:gpt-5.6-terra' then jsonb_set(model, '{sort_order}', '45'::jsonb, true)
            when 'openai:gpt-5.6-luna' then jsonb_set(model, '{sort_order}', '50'::jsonb, true)
            when 'kie:claude-opus-5-5' then jsonb_set(model, '{sort_order}', '10'::jsonb, true)
            when 'kie:claude-sonnet-5-5' then jsonb_set(model, '{sort_order}', '15'::jsonb, true)
            when 'kie:claude-haiku-5-5' then jsonb_set(model, '{sort_order}', '20'::jsonb, true)
            when 'kie:deepseek-v4-1-flash' then jsonb_set(model, '{sort_order}', '100'::jsonb, true)
            when 'kie:gemini-3-8-flash-openai' then jsonb_set(model, '{sort_order}', '205'::jsonb, true)
            when 'kie:gemini-3-6-flash-openai' then jsonb_set(model, '{sort_order}', '210'::jsonb, true)
            when 'kie:gemini-3.1-pro' then jsonb_set(model, '{sort_order}', '215'::jsonb, true)
            when 'kie:gemini-4-carbon-openai' then jsonb_set(model, '{sort_order}', '190'::jsonb, true)
            when 'kie:gemini-4-hydrogen-openai' then jsonb_set(model, '{sort_order}', '195'::jsonb, true)
            when 'kie:gemini-4-neon-openai' then jsonb_set(model, '{sort_order}', '200'::jsonb, true)
            when 'kie:gpt-6-2-astra' then jsonb_set(model, '{sort_order}', '300'::jsonb, true)
            when 'kie:gpt-6-2-sol' then jsonb_set(model, '{sort_order}', '305'::jsonb, true)
            when 'kie:gpt-6-1-sol' then jsonb_set(model, '{sort_order}', '310'::jsonb, true)
            when 'kie:gpt-6-astra' then jsonb_set(model, '{sort_order}', '320'::jsonb, true)
            when 'kie:gpt-5-6-sol' then jsonb_set(model, '{sort_order}', '330'::jsonb, true)
            when 'kie:gpt-5-6-terra' then jsonb_set(model, '{sort_order}', '340'::jsonb, true)
            when 'kie:gpt-5-6-luna' then jsonb_set(model, '{sort_order}', '350'::jsonb, true)
            when 'kie:grok-4-7' then jsonb_set(model, '{sort_order}', '400'::jsonb, true)
            when 'kie:kimi-k3-1-pro' then jsonb_set(model, '{sort_order}', '500'::jsonb, true)
            when 'kie:kimi-k3' then jsonb_set(model, '{sort_order}', '510'::jsonb, true)
            when 'kie:flux-3/klein-text-to-image' then jsonb_set(model, '{sort_order}', '10'::jsonb, true)
            when 'kie:gpt-image-2-6-sunburst-text-to-image' then jsonb_set(model, '{sort_order}', '100'::jsonb, true)
            when 'kie:gpt-image-2-6-flare-text-to-image' then jsonb_set(model, '{sort_order}', '110'::jsonb, true)
            when 'kie:gpt-image-2-5-sunburst-text-to-image' then jsonb_set(model, '{sort_order}', '120'::jsonb, true)
            when 'kie:gpt-image-2-5-flare-text-to-image' then jsonb_set(model, '{sort_order}', '130'::jsonb, true)
            when 'kie:gpt-image-2-text-to-image' then jsonb_set(model, '{sort_order}', '140'::jsonb, true)
            when 'kie:grok-imagine-image-2-0/text-to-image' then jsonb_set(model, '{sort_order}', '200'::jsonb, true)
            when 'kie:nano-banana-2-1' then jsonb_set(model, '{sort_order}', '310'::jsonb, true)
            when 'kie:nano-banana-2' then jsonb_set(model, '{sort_order}', '320'::jsonb, true)
            when 'kie:nano-banana-2-lite' then jsonb_set(model, '{sort_order}', '330'::jsonb, true)
            when 'kie:nano-banana-pro' then jsonb_set(model, '{sort_order}', '340'::jsonb, true)
            when 'kie:qwen3/text-to-image' then jsonb_set(model, '{sort_order}', '410'::jsonb, true)
            when 'kie:qwen2-1/text-to-image' then jsonb_set(model, '{sort_order}', '420'::jsonb, true)
            when 'kie:seedream/5-5-text-to-image' then jsonb_set(model, '{sort_order}', '500'::jsonb, true)
            when 'kie:seedream/5-flash-text-to-image' then jsonb_set(model, '{sort_order}', '510'::jsonb, true)
            when 'kie:seedream/5-pro-text-to-image' then jsonb_set(model, '{sort_order}', '520'::jsonb, true)
            when 'kie:seedream/4.5-text-to-image' then jsonb_set(model, '{sort_order}', '530'::jsonb, true)
            when 'kie:wan/2-7-image' then jsonb_set(model, '{sort_order}', '610'::jsonb, true)
            when 'kie:z-image' then jsonb_set(model, '{sort_order}', '710'::jsonb, true)
            when 'kie:gemini-4-carbon-openai' then model || jsonb_build_object(
                'kind', 'text', 'provider', 'kie', 'transport', 'kie_gemini_chat',
                'model_id', 'gemini-4-carbon-openai', 'display_name', 'Gemini 4 Carbon',
                'status', 'active', 'sort_order', 190,
                'capabilities', coalesce(model->'capabilities', '{}'::jsonb) || jsonb_build_object(
                    'image_input', true, 'temperature', false, 'structured_output', false,
                    'thinking_levels', jsonb_build_array('low', 'medium', 'high')
                )
            )
            when 'kie:gemini-4-hydrogen-openai' then model || jsonb_build_object(
                'kind', 'text', 'provider', 'kie', 'transport', 'kie_gemini_chat',
                'model_id', 'gemini-4-hydrogen-openai', 'display_name', 'Gemini 4 Hydrogen',
                'status', 'active', 'sort_order', 195,
                'capabilities', coalesce(model->'capabilities', '{}'::jsonb) || jsonb_build_object(
                    'image_input', true, 'temperature', false, 'structured_output', false,
                    'thinking_levels', jsonb_build_array('low', 'medium', 'high')
                )
            )
            when 'kie:gemini-4-neon-openai' then model || jsonb_build_object(
                'kind', 'text', 'provider', 'kie', 'transport', 'kie_gemini_chat',
                'model_id', 'gemini-4-neon-openai', 'display_name', 'Gemini 4 Neon',
                'status', 'active', 'sort_order', 200,
                'capabilities', coalesce(model->'capabilities', '{}'::jsonb) || jsonb_build_object(
                    'image_input', true, 'temperature', false, 'structured_output', false,
                    'thinking_levels', jsonb_build_array('low', 'medium', 'high', 'xhigh')
                )
            )
            when 'kie:kimi-k3-1-pro' then model || jsonb_build_object(
                'kind', 'text', 'provider', 'kie', 'transport', 'kie_openai_responses',
                'model_id', 'kimi-k3-1-pro', 'display_name', 'Kimi K3.1 Pro',
                'status', 'active', 'sort_order', 500,
                'capabilities', jsonb_build_object(
                    'image_input', true, 'temperature', false, 'structured_output', true,
                    'reasoning_efforts', jsonb_build_array('low', 'high', 'max')
                )
            )
            when 'kie:gpt-6-2-astra' then model || jsonb_build_object(
                'kind', 'text', 'provider', 'kie', 'transport', 'kie_responses',
                'model_id', 'gpt-6-2-astra', 'display_name', 'GPT-6.2 Astra',
                'status', 'active', 'sort_order', 300,
                'capabilities', coalesce(model->'capabilities', '{}'::jsonb) || jsonb_build_object('image_input', true)
            )
            when 'kie:gpt-6-2-sol' then model || jsonb_build_object(
                'kind', 'text', 'provider', 'kie', 'transport', 'kie_responses',
                'model_id', 'gpt-6-2-sol', 'display_name', 'GPT-6.2 Sol',
                'status', 'active', 'sort_order', 305,
                'capabilities', coalesce(model->'capabilities', '{}'::jsonb) || jsonb_build_object('image_input', true)
            )
            when 'kie:nano-banana-3' then model || jsonb_build_object(
                'kind', 'image', 'provider', 'kie', 'transport', 'kie_market_image_jobs',
                'model_id', 'nano-banana-3', 'display_name', 'Nano Banana 3',
                'status', 'active', 'sort_order', 300,
                'capabilities', jsonb_build_object(
                    'image_size', jsonb_build_array('1K', '2K'), 'aspect_ratio', true
                )
            )
            when 'kie:gpt-image-2-6-flare-text-to-image' then model || jsonb_build_object(
                'kind', 'image', 'provider', 'kie', 'transport', 'kie_market_image_jobs',
                'model_id', 'gpt-image-2-6/flare-text-to-image', 'display_name', 'GPT Image 2.6 Flare',
                'status', 'active', 'sort_order', 110,
                'capabilities', jsonb_build_object(
                    'image_size', jsonb_build_array('1K', '2K', '4K'), 'aspect_ratio', true
                )
            )
            when 'kie:gpt-image-2-6-sunburst-text-to-image' then model || jsonb_build_object(
                'kind', 'image', 'provider', 'kie', 'transport', 'kie_market_image_jobs',
                'model_id', 'gpt-image-2-6/sunburst-text-to-image', 'display_name', 'GPT Image 2.6 Sunburst',
                'status', 'active', 'sort_order', 100,
                'capabilities', jsonb_build_object(
                    'image_size', jsonb_build_array('1K', '2K', '4K'), 'aspect_ratio', true
                )
            )
            when 'kie:seedream/5-5-text-to-image' then model || jsonb_build_object(
                'kind', 'image', 'provider', 'kie', 'transport', 'kie_market_image_jobs',
                'model_id', 'seedream/5-5-text-to-image', 'display_name', 'Seedream 5.5',
                'status', 'active', 'sort_order', 500,
                'capabilities', jsonb_build_object(
                    'image_size', jsonb_build_array('1K', '1.5K', '2K', '3K'), 'aspect_ratio', true,
                    'output_format', jsonb_build_array('png', 'jpeg')
                )
            )
            when 'google:gemini-4-neon' then model || jsonb_build_object(
                'kind', 'text', 'provider', 'google', 'transport', 'gemini_generate_content',
                'model_id', 'gemini-4-neon', 'display_name', 'Gemini 4 Neon',
                'status', 'active', 'sort_order', 10,
                'capabilities', coalesce(model->'capabilities', '{}'::jsonb) || jsonb_build_object(
                    'image_input', true, 'temperature', false,
                    'thinking_levels', jsonb_build_array('low', 'medium', 'high'), 'structured_output', true
                )
            )
            when 'google:gemini-3.8-flash' then jsonb_set(model, '{sort_order}', '20'::jsonb, true)
            when 'google:gemini-3.6-flash' then jsonb_set(model, '{sort_order}', '25'::jsonb, true)
            when 'google:gemini-3.5-flash-lite' then jsonb_set(model, '{sort_order}', '30'::jsonb, true)
            when 'google:gemini-3.1-pro-preview' then jsonb_set(model, '{sort_order}', '35'::jsonb, true)
            when 'google:gemini-nano-banana-2.1' then jsonb_set(model, '{sort_order}', '10'::jsonb, true)
            when 'google:gemini-3.1-flash-image' then jsonb_set(model, '{sort_order}', '15'::jsonb, true)
            when 'google:gemini-3.1-flash-lite-image' then jsonb_set(model, '{sort_order}', '20'::jsonb, true)
            when 'google:gemini-3-pro-image' then jsonb_set(model, '{sort_order}', '30'::jsonb, true)
            when 'google:gemini-2.5-flash-image' then jsonb_set(model, '{sort_order}', '35'::jsonb, true)
            when 'google:gemini-nano-banana-3' then model || jsonb_build_object(
                'kind', 'image', 'provider', 'google', 'transport', 'gemini_generate_content',
                'model_id', 'gemini-nano-banana-3', 'display_name', 'Nano Banana 3',
                'status', 'active', 'sort_order', 5,
                'capabilities', coalesce(model->'capabilities', '{}'::jsonb) || jsonb_build_object('aspect_ratio', true)
            )
            else model
        end order by ordinal
    ) into next_models
      from jsonb_array_elements(source_row.payload->'models') with ordinality as entries(model, ordinal);

    -- Append missing KIE entries, while above-case updates normalize entries already present.
    next_models := next_models || (
        select coalesce(jsonb_agg(entry), '[]'::jsonb)
          from (values
            ('kie:gemini-4-carbon-openai', 'text', 'gemini-4-carbon-openai', 'Gemini 4 Carbon', 'kie_gemini_chat', 190, '{"image_input":true,"temperature":false,"structured_output":false,"thinking_levels":["low","medium","high"]}'::jsonb),
            ('kie:gemini-4-hydrogen-openai', 'text', 'gemini-4-hydrogen-openai', 'Gemini 4 Hydrogen', 'kie_gemini_chat', 195, '{"image_input":true,"temperature":false,"structured_output":false,"thinking_levels":["low","medium","high"]}'::jsonb),
            ('kie:gemini-4-neon-openai', 'text', 'gemini-4-neon-openai', 'Gemini 4 Neon', 'kie_gemini_chat', 200, '{"image_input":true,"temperature":false,"structured_output":false,"thinking_levels":["low","medium","high","xhigh"]}'::jsonb),
            ('kie:kimi-k3-1-pro', 'text', 'kimi-k3-1-pro', 'Kimi K3.1 Pro', 'kie_openai_responses', 500, '{"image_input":true,"temperature":false,"structured_output":true,"reasoning_efforts":["low","high","max"]}'::jsonb),
            ('kie:gpt-6-2-astra', 'text', 'gpt-6-2-astra', 'GPT-6.2 Astra', 'kie_responses', 300, '{"image_input":true,"temperature":false,"structured_output":true,"reasoning_efforts":["low","medium","high","xhigh","max"]}'::jsonb),
            ('kie:gpt-6-2-sol', 'text', 'gpt-6-2-sol', 'GPT-6.2 Sol', 'kie_responses', 305, '{"image_input":true,"temperature":false,"structured_output":true,"reasoning_efforts":["low","medium","high","xhigh","max"]}'::jsonb),
            ('kie:nano-banana-3', 'image', 'nano-banana-3', 'Nano Banana 3', 'kie_market_image_jobs', 300, '{"image_size":["1K","2K"],"aspect_ratio":true}'::jsonb),
            ('kie:gpt-image-2-6-sunburst-text-to-image', 'image', 'gpt-image-2-6/sunburst-text-to-image', 'GPT Image 2.6 Sunburst', 'kie_market_image_jobs', 100, '{"image_size":["1K","2K","4K"],"aspect_ratio":true}'::jsonb),
            ('kie:gpt-image-2-6-flare-text-to-image', 'image', 'gpt-image-2-6/flare-text-to-image', 'GPT Image 2.6 Flare', 'kie_market_image_jobs', 110, '{"image_size":["1K","2K","4K"],"aspect_ratio":true}'::jsonb),
            ('kie:seedream/5-5-text-to-image', 'image', 'seedream/5-5-text-to-image', 'Seedream 5.5', 'kie_market_image_jobs', 500, '{"image_size":["1K","1.5K","2K","3K"],"aspect_ratio":true,"output_format":["png","jpeg"]}'::jsonb)
          ) as spec(key, kind, model_id, display_name, transport, sort_order, capabilities)
          cross join lateral (select jsonb_build_object(
            'key', spec.key, 'kind', spec.kind, 'model_id', spec.model_id, 'display_name', spec.display_name,
            'provider', 'kie', 'transport', spec.transport, 'sort_order', spec.sort_order,
            'status', 'active', 'capabilities', spec.capabilities
          ) as entry) built
         where not exists (select 1 from jsonb_array_elements(next_models) model where model->>'key' = spec.key)
    );

    if not exists (select 1 from jsonb_array_elements(next_models) model where model->>'key' = 'google:gemini-4-neon') then
        next_models := next_models || jsonb_build_array(jsonb_build_object(
            'key', 'google:gemini-4-neon',
            'kind', 'text',
            'provider', 'google',
            'transport', 'gemini_generate_content',
            'model_id', 'gemini-4-neon',
            'display_name', 'Gemini 4 Neon',
            'status', 'active',
            'sort_order', 10,
            'capabilities', jsonb_build_object(
                'image_input', true,
                'temperature', false,
                'thinking_levels', jsonb_build_array('low', 'medium', 'high'),
                'structured_output', true
            )
        ));
    end if;
    if not exists (select 1 from jsonb_array_elements(next_models) model where model->>'key' = 'google:gemini-nano-banana-3') then
        next_models := next_models || jsonb_build_array(jsonb_build_object(
            'key', 'google:gemini-nano-banana-3',
            'kind', 'image',
            'provider', 'google',
            'transport', 'gemini_generate_content',
            'model_id', 'gemini-nano-banana-3',
            'display_name', 'Nano Banana 3',
            'status', 'active',
            'sort_order', 5,
            'capabilities', jsonb_build_object('aspect_ratio', true)
        ));
    end if;

    next_payload := jsonb_set(
        jsonb_set(
            jsonb_set(source_row.payload, '{version}', to_jsonb(target_version), true),
            '{generated_at}', to_jsonb(timezone('utc', now())::text), true
        ),
        '{models}', next_models, true
    );
    next_payload := jsonb_set(next_payload, '{minimum_app_version}', to_jsonb(target_minimum_app_version), true);

    insert into public.ai_model_catalog_versions (
        version, schema_version, channel, status, payload, minimum_app_version, published_at
    ) values (
        target_version, source_row.schema_version, 'development', 'published', next_payload,
        target_minimum_app_version, timezone('utc', now())
    );
end
$$;

do $$
declare
    published_payload jsonb;
begin
    published_payload := public.get_ai_model_catalog('development', '0.7.4');
    if published_payload->>'version' is distinct from '2026-12-09-ai-model-refresh-development-4'
       or published_payload->>'minimum_app_version' is distinct from '0.7.4' then
        raise exception 'Development catalog version or minimum app version verification failed';
    end if;
end
$$;

commit;

with catalog as (
    select public.get_ai_model_catalog('development', '0.7.4') as payload
)
select payload->>'version' as catalog_version,
       payload->>'minimum_app_version' as minimum_app_version,
       model->>'key' as model_key,
       model->>'status' as model_status,
       model->>'sort_order' as sort_order
  from catalog
 cross join lateral jsonb_array_elements(payload->'models') model
 where model->>'key' in (
     'google:gemini-4-argon', 'kie:gemini-4-argon', 'kie:gemini-4-argon-openai',
     'google:gemini-4-carbon', 'google:gemini-4-neon',
     'google:gemini-nano-banana-3', 'kie:gemini-4-neon-openai', 'kie:kimi-k3-1-pro', 'kie:gpt-6-2-astra', 'kie:gpt-6-2-sol', 'kie:nano-banana-3',
     'kie:gpt-image-2-6-sunburst-text-to-image', 'kie:gpt-image-2-6-flare-text-to-image',
     'kie:seedream/5-5-text-to-image',
     'openai:gpt-6.2-astra', 'openai:gpt-6.2-sol',
     'openai:gpt-6.1-sol', 'openai:gpt-6.1-terra',
     'openai:gpt-6-astra', 'openai:gpt-6-sol', 'openai:gpt-6-luna',
     'openai:gpt-5.6-sol', 'openai:gpt-5.6-terra', 'openai:gpt-5.6-luna',
     'openai:gpt-image-2.6-sunburst', 'openai:gpt-image-2.6-flare',
     'openai:gpt-image-2.5-sunburst', 'openai:gpt-image-2.5-flare', 'openai:gpt-image-2',
     'anthropic:claude-opus-5-5', 'anthropic:claude-sonnet-5-5', 'anthropic:claude-haiku-5-5', 'anthropic:claude-fable-5-1',
     'kie:claude-opus-5-5', 'kie:claude-sonnet-5-5', 'kie:claude-haiku-5-5',
     'kie:gemini-4-carbon-openai', 'kie:gemini-4-hydrogen-openai',
     'kie:deepseek-v4-1-flash', 'kie:gemini-3-8-flash-openai', 'kie:gemini-3-6-flash-openai', 'kie:gemini-3.1-pro',
     'kie:gpt-6-1-sol', 'kie:gpt-6-astra', 'kie:gpt-5-6-sol', 'kie:gpt-5-6-terra', 'kie:gpt-5-6-luna',
     'kie:grok-4-7', 'kie:kimi-k3', 'kie:flux-3/klein-text-to-image',
     'kie:gpt-image-2-5-sunburst-text-to-image', 'kie:gpt-image-2-5-flare-text-to-image', 'kie:gpt-image-2-text-to-image',
     'kie:grok-imagine-image-2-0/text-to-image', 'kie:nano-banana-2-1', 'kie:nano-banana-2', 'kie:nano-banana-2-lite', 'kie:nano-banana-pro',
     'kie:qwen3/text-to-image', 'kie:qwen2-1/text-to-image', 'kie:seedream/5-flash-text-to-image', 'kie:seedream/5-pro-text-to-image',
     'kie:seedream/4.5-text-to-image', 'kie:wan/2-7-image', 'kie:z-image'
 )
 order by model->>'kind', model->>'sort_order', model->>'key';

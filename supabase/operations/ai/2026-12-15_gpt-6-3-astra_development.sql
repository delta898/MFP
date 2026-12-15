-- Publish GPT-6.3 Astra for OpenAI and KIE.ai to BlogGenius Development.
-- Execute only against the Development catalog.

begin;

do $$
declare
    source_row public.ai_model_catalog_versions%rowtype;
    next_models jsonb;
    next_payload jsonb;
    target_version constant text := '2026-12-15-gpt-6-3-astra-development-1';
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

    next_models := source_row.payload->'models';
    if not exists (select 1 from jsonb_array_elements(next_models) model where model->>'key' = 'openai:gpt-6.3-astra') then
        next_models := next_models || jsonb_build_array(jsonb_build_object(
            'key', 'openai:gpt-6.3-astra',
            'kind', 'text',
            'provider', 'openai',
            'transport', 'openai_chat_completions',
            'model_id', 'gpt-6.3-astra',
            'display_name', 'GPT-6.3 Astra',
            'status', 'active',
            'sort_order', 1,
            'capabilities', jsonb_build_object(
                'image_input', true,
                'temperature', false,
                'structured_output', true,
                'reasoning_efforts', jsonb_build_array('low', 'medium', 'high', 'xhigh', 'max')
            )
        ));
    end if;
    if not exists (select 1 from jsonb_array_elements(next_models) model where model->>'key' = 'kie:gpt-6-3-astra') then
        next_models := next_models || jsonb_build_array(jsonb_build_object(
            'key', 'kie:gpt-6-3-astra',
            'kind', 'text',
            'provider', 'kie',
            'transport', 'kie_responses',
            'model_id', 'gpt-6-3-astra',
            'display_name', 'GPT-6.3 Astra',
            'status', 'active',
            'sort_order', 295,
            'capabilities', jsonb_build_object(
                'image_input', true,
                'temperature', false,
                'structured_output', true,
                'reasoning_efforts', jsonb_build_array('low', 'medium', 'high', 'xhigh', 'max')
            )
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
    if published_payload->>'version' is distinct from '2026-12-15-gpt-6-3-astra-development-1'
       or not exists (select 1 from jsonb_array_elements(published_payload->'payload'->'models') model
                       where model->>'key' = 'openai:gpt-6.3-astra' and model->>'transport' = 'openai_chat_completions')
       or not exists (select 1 from jsonb_array_elements(published_payload->'payload'->'models') model
                       where model->>'key' = 'kie:gpt-6-3-astra' and model->>'transport' = 'kie_responses') then
        raise exception 'GPT-6.3 Development catalog verification failed';
    end if;
end
$$;

commit;

select model->>'key' as model_key,
       model->>'provider' as provider,
       model->>'transport' as transport,
       model->>'model_id' as model_id,
       model->>'sort_order' as sort_order,
       model->'capabilities' as capabilities
  from jsonb_array_elements(public.get_ai_model_catalog('development', '0.7.4')->'payload'->'models') model
 where model->>'key' in ('openai:gpt-6.3-astra', 'kie:gpt-6-3-astra')
 order by model->>'sort_order';

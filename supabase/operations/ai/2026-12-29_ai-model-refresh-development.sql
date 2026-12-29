-- Development only. Claude 5.6 / Fable 5.2 and KIE Muse Image 2.0.
begin;

do $$
declare
    source_row public.ai_model_catalog_versions%rowtype;
    next_models jsonb;
    next_payload jsonb;
    result jsonb;
    target_version constant text := '2026-12-29-ai-model-refresh-development-1';
    target_minimum_app_version constant text := '0.7.6';
begin
    if exists (select 1 from public.ai_model_catalog_versions where version = target_version) then
        raise exception 'Catalog version % already exists', target_version;
    end if;
    select * into source_row
      from public.ai_model_catalog_versions
     where status = 'published' and channel = 'development'
       and public.ai_catalog_version_tuple(minimum_app_version)
           <= public.ai_catalog_version_tuple(target_minimum_app_version)
     order by published_at desc nulls last, created_at desc limit 1;
    if source_row.version is distinct from '2026-12-21-kie-gpt-image-2-6-key-fix-development-3'
       or jsonb_typeof(source_row.payload->'models') is distinct from 'array' then
        raise exception 'Unexpected Development source catalog; review before publishing';
    end if;

    select jsonb_agg(
        case m->>'key'
            when 'anthropic:claude-fable-5-2' then jsonb_set(m, '{capabilities,temperature}', 'false')
            when 'anthropic:claude-fable-5-1' then jsonb_set(m, '{sort_order}', '40')
            when 'anthropic:claude-opus-5-5' then jsonb_set(m, '{sort_order}', '30')
            when 'anthropic:claude-sonnet-5-5' then jsonb_set(m, '{sort_order}', '35')
            when 'kie:claude-opus-5-5' then jsonb_set(m, '{sort_order}', '40')
            when 'kie:claude-sonnet-5-5' then jsonb_set(m, '{sort_order}', '45')
            else m
        end order by ordinal
    ) into next_models
      from jsonb_array_elements(source_row.payload->'models') with ordinality as entries(m, ordinal);

    select next_models || jsonb_agg(jsonb_build_object(
        'key', provider || ':' || code, 'kind', 'text', 'provider', provider,
        'transport', transport, 'model_id', code, 'display_name', label,
        'status', 'active', 'sort_order', position,
        'capabilities', jsonb_build_object('image_input', image_input, 'temperature', false, 'structured_output', false)
    )) into next_models
    from (values
        ('anthropic', 'claude-fable-5-2', 'Claude Fable 5.2', 'anthropic_openai_compat', 5, true),
        ('anthropic', 'claude-opus-5-6', 'Claude Opus 5.6', 'anthropic_openai_compat', 10, true),
        ('anthropic', 'claude-sonnet-5-6', 'Claude Sonnet 5.6', 'anthropic_openai_compat', 15, true),
        ('kie', 'claude-fable-5-2', 'Claude Fable 5.2', 'kie_claude_messages', 5, false),
        ('kie', 'claude-opus-5-6', 'Claude Opus 5.6', 'kie_claude_messages', 10, false),
        ('kie', 'claude-sonnet-5-6', 'Claude Sonnet 5.6', 'kie_claude_messages', 15, false)
    ) as additions(provider, code, label, transport, position, image_input)
    where not exists (select 1 from jsonb_array_elements(next_models) m
                       where m->>'key' = provider || ':' || code);

    next_models := next_models || jsonb_build_array(jsonb_build_object(
        'key', 'kie:muse/image-2-0', 'kind', 'image', 'provider', 'kie',
        'transport', 'kie_market_image_jobs', 'model_id', 'muse/image-2-0',
        'display_name', 'Muse Image 2.0', 'status', 'active', 'sort_order', 610,
        'capabilities', jsonb_build_object('image_size', jsonb_build_array('1K', '2K'),
            'aspect_ratio', true, 'output_format', jsonb_build_array('png', 'jpeg', 'webp'))
    ));
    next_payload := source_row.payload || jsonb_build_object(
        'version', target_version, 'minimum_app_version', target_minimum_app_version,
        'generated_at', timezone('utc', now())::text, 'models', next_models
    );
    insert into public.ai_model_catalog_versions
        (version, schema_version, channel, status, payload, minimum_app_version, published_at)
    values (target_version, source_row.schema_version, 'development', 'published',
        next_payload, target_minimum_app_version, timezone('utc', now()));
    result := public.get_ai_model_catalog('development', '0.7.6');
    if result->>'version' is distinct from '2026-12-29-ai-model-refresh-development-1'
       or result->>'minimum_app_version' is distinct from '0.7.6'
       or not exists (select 1 from jsonb_array_elements(result#>'{payload,models}') m
                      where m->>'key' = 'kie:muse/image-2-0' and m->>'model_id' = 'muse/image-2-0')
       or (select count(*) from jsonb_array_elements(result#>'{payload,models}') m
           where m->>'key' in (
               'anthropic:claude-fable-5-2', 'anthropic:claude-opus-5-6', 'anthropic:claude-sonnet-5-6',
               'kie:claude-fable-5-2', 'kie:claude-opus-5-6', 'kie:claude-sonnet-5-6'
           )) <> 6 then
        raise exception 'Development catalog verification failed';
    end if;
end
$$;
commit;

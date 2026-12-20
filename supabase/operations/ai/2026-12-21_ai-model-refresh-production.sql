-- Production-only AI model catalog update for BlogGenius 0.7.5-dev1.
-- Re-keys KIE GPT Image 2.6 entries to provider:model_id and adds the
-- requested Gemini Helium and KIE image models.

begin;

do $$
declare
    source_row public.ai_model_catalog_versions%rowtype;
    next_models jsonb;
    next_payload jsonb;
    target_version constant text := '2026-12-21-ai-model-refresh-production-1';
    target_minimum_app_version constant text := '0.7.5';
begin
    if exists (select 1 from public.ai_model_catalog_versions where version = target_version) then
        raise exception 'Catalog version % already exists; no rows were changed', target_version;
    end if;

    select * into source_row
      from public.ai_model_catalog_versions
     where status = 'published'
       and channel = 'production'
       and public.ai_catalog_version_tuple(minimum_app_version)
           <= public.ai_catalog_version_tuple(target_minimum_app_version)
     order by published_at desc nulls last, created_at desc
     limit 1;

    if source_row.version is distinct from '2026-12-15-gpt-6-3-astra-production-1'
       or jsonb_typeof(source_row.payload->'models') is distinct from 'array' then
        raise exception 'Unexpected Production catalog baseline; no rows were changed';
    end if;
    if (select count(*) from jsonb_array_elements(source_row.payload->'models') model
         where (model->>'key', model->>'model_id') in (
             ('kie:gpt-image-2-6-sunburst-text-to-image', 'gpt-image-2-6/sunburst-text-to-image'),
             ('kie:gpt-image-2-6-flare-text-to-image', 'gpt-image-2-6/flare-text-to-image')
         )) <> 2 then
        raise exception 'Expected both current GPT Image 2.6 KIE entries before key correction';
    end if;
    if exists (select 1 from jsonb_array_elements(source_row.payload->'models') model
                where model->>'key' in (
                    'google:gemini-helium', 'kie:kling-4-0/image',
                    'kie:gpt-image-2-6/economy-text-to-image', 'kie:minimax-h3/text-to-image'
                )) then
        raise exception 'A requested model already exists in the source catalog';
    end if;

    select jsonb_agg(
        case model->>'key'
            when 'kie:gpt-image-2-6-sunburst-text-to-image'
                then model || jsonb_build_object('key', 'kie:gpt-image-2-6/sunburst-text-to-image')
            when 'kie:gpt-image-2-6-flare-text-to-image'
                then model || jsonb_build_object('key', 'kie:gpt-image-2-6/flare-text-to-image')
            else model
        end order by ordinal
    ) into next_models
      from jsonb_array_elements(source_row.payload->'models') with ordinality as entries(model, ordinal);

    next_models := next_models || jsonb_build_array(
        jsonb_build_object(
            'key', 'google:gemini-helium', 'kind', 'text', 'provider', 'google',
            'transport', 'gemini_generate_content', 'model_id', 'gemini-helium',
            'display_name', 'Gemini Helium', 'status', 'active', 'sort_order', 15,
            'capabilities', jsonb_build_object(
                'image_input', true, 'temperature', false, 'structured_output', true,
                'thinking_levels', jsonb_build_array('minimal', 'low', 'medium', 'high', 'xhigh')
            )
        ),
        jsonb_build_object(
            'key', 'kie:gpt-image-2-6/economy-text-to-image', 'kind', 'image', 'provider', 'kie',
            'transport', 'kie_market_image_jobs', 'model_id', 'gpt-image-2-6/economy-text-to-image',
            'display_name', 'GPT Image 2.6 Economy', 'status', 'active', 'sort_order', 115,
            'capabilities', jsonb_build_object('image_size', jsonb_build_array('1K'), 'aspect_ratio', true)
        ),
        jsonb_build_object(
            'key', 'kie:kling-4-0/image', 'kind', 'image', 'provider', 'kie',
            'transport', 'kie_market_image_jobs', 'model_id', 'kling-4-0/image',
            'display_name', 'Kling Image 4.0', 'status', 'active', 'sort_order', 250,
            'capabilities', jsonb_build_object('image_size', jsonb_build_array('2K', '4K', '8K'), 'aspect_ratio', true)
        ),
        jsonb_build_object(
            'key', 'kie:minimax-h3/text-to-image', 'kind', 'image', 'provider', 'kie',
            'transport', 'kie_market_image_jobs', 'model_id', 'minimax-h3/text-to-image',
            'display_name', 'MiniMax H3 Image', 'status', 'active', 'sort_order', 600,
            'capabilities', jsonb_build_object(
                'image_size', jsonb_build_array('1K', '2K', '4K'), 'aspect_ratio', true,
                'output_format', jsonb_build_array('png', 'jpeg')
            )
        )
    );

    if exists (
        select 1 from jsonb_array_elements(next_models) model
         group by model->>'key' having count(*) > 1
    ) then
        raise exception 'Duplicate model keys found; no catalog was published';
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
        target_version, source_row.schema_version, 'production', 'published', next_payload,
        target_minimum_app_version, timezone('utc', now())
    );
end
$$;

do $$
declare
    published_payload jsonb;
begin
    published_payload := public.get_ai_model_catalog('production', '0.7.5-dev1');
    if published_payload->>'version' is distinct from '2026-12-21-ai-model-refresh-production-1'
       or published_payload->>'minimum_app_version' is distinct from '0.7.5'
       or (select count(*) from jsonb_array_elements(published_payload#>'{payload,models}') model
            where model->>'key' = ('kie:' || (model->>'model_id'))
              and model->>'key' in (
                  'kie:gpt-image-2-6/sunburst-text-to-image',
                  'kie:gpt-image-2-6/flare-text-to-image',
                  'kie:gpt-image-2-6/economy-text-to-image',
                  'kie:kling-4-0/image', 'kie:minimax-h3/text-to-image'
              )) <> 5
       or not exists (
           select 1 from jsonb_array_elements(published_payload#>'{payload,models}') model
            where model->>'key' = 'google:gemini-helium'
              and model->>'model_id' = 'gemini-helium'
       ) then
        raise exception 'Production AI catalog verification failed';
    end if;
end
$$;

commit;

select public.get_ai_model_catalog('production', '0.7.5-dev1')->>'version' as production_catalog_version;

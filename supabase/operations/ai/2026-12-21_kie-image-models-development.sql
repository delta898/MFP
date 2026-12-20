-- Development-only KIE image catalog update for BlogGenius 0.7.5.
-- Adds the GPT Image 2.6 Economy and MiniMax H3 Image text-to-image routes.

begin;

do $$
declare
    source_row public.ai_model_catalog_versions%rowtype;
    next_payload jsonb;
    next_models jsonb;
    target_version constant text := '2026-12-21-kie-image-models-development-2';
    target_minimum_app_version constant text := '0.7.5';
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
    if exists (
        select 1 from jsonb_array_elements(source_row.payload->'models') model
         where model->>'key' in (
             'kie:gpt-image-2-6-economy-text-to-image',
             'kie:minimax-h3/text-to-image'
         )
    ) then
        raise exception 'A requested KIE image model already exists in the source catalog';
    end if;

    select jsonb_agg(model order by ordinal)
      into next_models
      from jsonb_array_elements(source_row.payload->'models') with ordinality as entries(model, ordinal);

    next_models := next_models || jsonb_build_array(
        jsonb_build_object(
            'key', 'kie:gpt-image-2-6-economy-text-to-image',
            'kind', 'image',
            'provider', 'kie',
            'transport', 'kie_market_image_jobs',
            'model_id', 'gpt-image-2-6/economy-text-to-image',
            'display_name', 'GPT Image 2.6 Economy',
            'status', 'active',
            'sort_order', 115,
            'capabilities', jsonb_build_object(
                'image_size', jsonb_build_array('1K'),
                'aspect_ratio', true
            )
        ),
        jsonb_build_object(
            'key', 'kie:minimax-h3/text-to-image',
            'kind', 'image',
            'provider', 'kie',
            'transport', 'kie_market_image_jobs',
            'model_id', 'minimax-h3/text-to-image',
            'display_name', 'MiniMax H3 Image',
            'status', 'active',
            'sort_order', 600,
            'capabilities', jsonb_build_object(
                'image_size', jsonb_build_array('1K', '2K', '4K'),
                'aspect_ratio', true,
                'output_format', jsonb_build_array('png', 'jpeg')
            )
        )
    );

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
    published_payload := public.get_ai_model_catalog('development', '0.7.5-dev1');
    if published_payload->>'version' is distinct from '2026-12-21-kie-image-models-development-2'
       or published_payload->>'minimum_app_version' is distinct from '0.7.5'
       or not exists (
           select 1 from jsonb_array_elements(published_payload#>'{payload,models}') model
            where model->>'key' = 'kie:gpt-image-2-6-economy-text-to-image'
              and model->>'model_id' = 'gpt-image-2-6/economy-text-to-image'
       )
       or not exists (
           select 1 from jsonb_array_elements(published_payload#>'{payload,models}') model
            where model->>'key' = 'kie:minimax-h3/text-to-image'
              and model->>'model_id' = 'minimax-h3/text-to-image'
       ) then
        raise exception 'Development KIE image catalog verification failed';
    end if;
end
$$;

commit;

select public.get_ai_model_catalog('development', '0.7.5-dev1')->>'version' as development_catalog_version;

-- Development-only correction for GPT Image 2.6 selectable catalog keys.
-- Keys must match `provider:model_id`; the KIE model IDs contain slashes.

begin;

do $$
declare
    source_row public.ai_model_catalog_versions%rowtype;
    next_payload jsonb;
    next_models jsonb;
    target_version constant text := '2026-12-21-kie-gpt-image-2-6-key-fix-development-3';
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
    if (select count(*) from jsonb_array_elements(source_row.payload->'models') model
         where model->>'key' in (
             'kie:gpt-image-2-6-sunburst-text-to-image',
             'kie:gpt-image-2-6-flare-text-to-image',
             'kie:gpt-image-2-6-economy-text-to-image'
         )) <> 3 then
        raise exception 'Expected the three GPT Image 2.6 tier entries before correction';
    end if;

    select jsonb_agg(
        case model->>'key'
            when 'kie:gpt-image-2-6-sunburst-text-to-image'
                then model || jsonb_build_object('key', 'kie:gpt-image-2-6/sunburst-text-to-image')
            when 'kie:gpt-image-2-6-flare-text-to-image'
                then model || jsonb_build_object('key', 'kie:gpt-image-2-6/flare-text-to-image')
            when 'kie:gpt-image-2-6-economy-text-to-image'
                then model || jsonb_build_object('key', 'kie:gpt-image-2-6/economy-text-to-image')
            else model
        end order by ordinal
    ) into next_models
      from jsonb_array_elements(source_row.payload->'models') with ordinality as entries(model, ordinal);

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
    if published_payload->>'version' is distinct from '2026-12-21-kie-gpt-image-2-6-key-fix-development-3'
       or (select count(*) from jsonb_array_elements(published_payload#>'{payload,models}') model
            where (model->>'key') = ('kie:' || (model->>'model_id'))
              and model->>'key' in (
                  'kie:gpt-image-2-6/sunburst-text-to-image',
                  'kie:gpt-image-2-6/flare-text-to-image',
                  'kie:gpt-image-2-6/economy-text-to-image'
              )) <> 3 then
        raise exception 'GPT Image 2.6 Development catalog key verification failed';
    end if;
end
$$;

commit;

select public.get_ai_model_catalog('development', '0.7.5-dev1')->>'version' as development_catalog_version;

-- Development only. Order Claude models by tier, then descending version.
begin;

do $$
declare
    source_row public.ai_model_catalog_versions%rowtype;
    target_version constant text := '2026-12-29-claude-order-development-1';
    next_models jsonb;
    next_payload jsonb;
    result jsonb;
    strict_count integer;
begin
    if exists (select 1 from public.ai_model_catalog_versions where version = target_version) then
        raise exception 'Catalog version % already exists', target_version;
    end if;
    select * into source_row
      from public.ai_model_catalog_versions
     where channel = 'development' and status = 'published'
       and public.ai_catalog_version_tuple(minimum_app_version)
           <= public.ai_catalog_version_tuple('0.7.6')
     order by published_at desc nulls last, created_at desc limit 1;
    if source_row.version is distinct from '2026-12-29-ai-model-refresh-development-1'
       or jsonb_typeof(source_row.payload->'models') is distinct from 'array' then
        raise exception 'Unexpected Development source catalog; review before publishing';
    end if;

    with positions(key, position) as (values
        ('anthropic:claude-fable-5-2', 5),
        ('anthropic:claude-fable-5-1', 10),
        ('anthropic:claude-opus-5-6', 15),
        ('anthropic:claude-opus-5-5', 20),
        ('anthropic:claude-sonnet-5-6', 25),
        ('anthropic:claude-sonnet-5-5', 30),
        ('anthropic:claude-haiku-5-5', 35),
        ('kie:claude-fable-5-2', 5),
        ('kie:claude-opus-5-6', 10),
        ('kie:claude-opus-5-5', 15),
        ('kie:claude-sonnet-5-6', 20),
        ('kie:claude-sonnet-5-5', 25),
        ('kie:claude-haiku-5-5', 30)
    ), models as (
        select m, ordinal, p.position
          from jsonb_array_elements(source_row.payload->'models') with ordinality as e(m, ordinal)
          left join positions p on p.key = m->>'key' and m->>'status' = 'active'
    )
    select jsonb_agg(case when position is null then m
                          else jsonb_set(m, '{sort_order}', to_jsonb(position)) end order by ordinal),
           count(position)
      into next_models, strict_count
      from models;

    if strict_count <> 13 then
        raise exception 'Expected 13 active Claude models, found %', strict_count;
    end if;

    next_payload := source_row.payload || jsonb_build_object(
        'version', target_version, 'generated_at', timezone('utc', now())::text, 'models', next_models
    );
    insert into public.ai_model_catalog_versions
        (version, schema_version, channel, status, payload, minimum_app_version, published_at)
    values (target_version, source_row.schema_version, 'development', 'published',
        next_payload, source_row.minimum_app_version, timezone('utc', now()));

    result := public.get_ai_model_catalog('development', '0.7.6');
    if result->>'version' is distinct from target_version then
        raise exception 'Development catalog verification failed';
    end if;
end
$$;
commit;

select m->>'key' as key, m->>'sort_order' as sort_order
  from jsonb_array_elements(public.get_ai_model_catalog('development', '0.7.6')#>'{payload,models}') m
 where m->>'provider' in ('anthropic', 'kie') and m->>'model_id' like 'claude%' and m->>'status' = 'active'
 order by m->>'provider', (m->>'sort_order')::int;

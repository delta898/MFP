-- One-time reconciliation before the counted-session retry migration.
-- Preserve original statements and change only the production history identifier.
begin;
set local lock_timeout = '5s';
lock table supabase_migrations.schema_migrations in share row exclusive mode;
do $$
begin
    if (select md5(prosrc) from pg_proc
        where oid = 'public.reserve_smart_usage(text,text,text,text,text,jsonb)'::regprocedure)
        is distinct from 'e6bca0d7ad97e0a84dcdde357dcf67d7' then
        raise exception 'Unexpected smart usage function. Review migration history first.';
    end if;
    update supabase_migrations.schema_migrations
       set version = '20261217214743', name = 'reactivate_smart_usage_sessions'
     where version = '20261220192259'
       and name = 'reactivate_smart_usage_sessions_production';
    if not found then
        raise exception 'Expected Production migration record is missing';
    end if;
end
$$;
commit;

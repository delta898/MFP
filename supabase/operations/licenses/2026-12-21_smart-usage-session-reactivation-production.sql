-- Production application of the expired smart usage session reactivation fix.
-- Prerequisites: the smart capability usage tables and helper functions from
-- migrations 202608270006 and 202608270007 are already installed.

begin;

do $$
begin
    if to_regclass('public.license_capability_usage_sessions') is null
       or to_regclass('public.license_capability_usage_operations') is null
       or to_regprocedure('public._smart_usage_authorize(text,text)') is null
       or to_regprocedure('public._smart_usage_kst_period_bounds(timestamptz)') is null then
        raise exception 'Smart usage schema prerequisites are missing; no function was changed';
    end if;
end
$$;

-- Reuse an expired monthly usage session row instead of inserting a duplicate
-- for the same (license, capability, period, session) unique key.
create or replace function public.reserve_smart_usage(
    p_license_key text,
    p_hwid text,
    p_capability text,
    p_session_id text,
    p_operation_id text,
    p_metadata jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
    v_now timestamptz := timezone('utc', now());
    v_capability text := trim(lower(coalesce(p_capability, '')));
    v_public_session_id text := trim(coalesce(p_session_id, ''));
    v_operation_id text := trim(coalesce(p_operation_id, ''));
    v_license_id uuid;
    v_plan_code text;
    v_plan_name text;
    v_limits jsonb;
    v_rules jsonb;
    v_period_start timestamptz;
    v_period_end timestamptz;
    v_limit integer;
    v_request_limit integer;
    v_session_ttl_seconds integer;
    v_session_row_id uuid;
    v_session_state text;
    v_session_expires_at timestamptz;
    v_request_count integer;
    v_active_reservations integer;
    v_used_count integer;
    v_existing_state text;
    v_existing_expires_at timestamptz;
begin
    if v_capability not in ('content_idea', 'keyword_discovery', 'title_recommendation') then
        return jsonb_build_object('success', false, 'code', 'INVALID_CAPABILITY', 'message', '지원하지 않는 스마트 기능입니다.');
    end if;
    if v_public_session_id = '' or length(v_public_session_id) > 160 then
        return jsonb_build_object('success', false, 'code', 'INVALID_SESSION_ID', 'message', '스마트 기능 세션 정보가 올바르지 않습니다.');
    end if;
    if v_operation_id = '' or length(v_operation_id) > 160 then
        return jsonb_build_object('success', false, 'code', 'INVALID_OPERATION_ID', 'message', '스마트 기능 작업 정보가 올바르지 않습니다.');
    end if;

    select * into v_license_id, v_plan_code, v_plan_name, v_limits, v_rules
      from public._smart_usage_authorize(p_license_key, p_hwid);
    if v_license_id is null then
        return jsonb_build_object('success', false, 'code', 'LICENSE_UNAVAILABLE', 'message', '스마트 기능을 사용할 수 있는 라이선스를 확인하지 못했습니다.');
    end if;

    perform 1 from public.licenses where id = v_license_id for update;
    select period_start, period_end into v_period_start, v_period_end
      from public._smart_usage_kst_period_bounds(v_now);
    v_limit := greatest(coalesce((v_limits ->> v_capability)::integer, 0), 0);
    v_request_limit := greatest(coalesce((v_rules ->> (v_capability || '_requests_per_session'))::integer, 1), 1);
    v_session_ttl_seconds := greatest(coalesce((v_rules ->> 'session_ttl_seconds')::integer, 900), 60);

    update public.license_capability_usage_operations
       set state = 'released', released_at = coalesce(released_at, v_now), updated_at = v_now
     where license_id = v_license_id
       and capability = v_capability
       and state = 'reserved'
       and reservation_expires_at <= v_now;

    update public.license_capability_usage_sessions
       set state = 'expired', updated_at = v_now
     where license_id = v_license_id
       and capability = v_capability
       and period_start = v_period_start
       and state = 'active'
       and expires_at <= v_now;

    select state, reservation_expires_at into v_existing_state, v_existing_expires_at
      from public.license_capability_usage_operations
     where license_id = v_license_id and capability = v_capability and operation_id = v_operation_id
     for update;
    if v_existing_state = 'committed' or (v_existing_state = 'reserved' and v_existing_expires_at > v_now) then
        return jsonb_build_object(
            'success', true,
            'idempotent', true,
            'session_id', v_public_session_id,
            'operation_id', v_operation_id
        );
    end if;

    select id, state, expires_at, request_count
      into v_session_row_id, v_session_state, v_session_expires_at, v_request_count
      from public.license_capability_usage_sessions
     where license_id = v_license_id
       and capability = v_capability
       and period_start = v_period_start
       and session_id = v_public_session_id
     for update;

    if v_session_row_id is null or v_session_state <> 'active' or v_session_expires_at <= v_now then
        select count(*)::integer into v_used_count
          from public.license_capability_usage_sessions s
         where s.license_id = v_license_id
           and s.capability = v_capability
           and s.period_start = v_period_start
           and (s.request_count > 0 or s.state = 'active');
        if v_used_count >= v_limit then
            return jsonb_build_object(
                'success', false,
                'code', 'SMART_USAGE_EXHAUSTED',
                'message', '이번 달 사용 가능 횟수를 모두 사용했습니다.',
                'usage', jsonb_build_object('capability', v_capability, 'limit', v_limit, 'used', v_used_count, 'remaining', 0)
            );
        end if;
        insert into public.license_capability_usage_sessions (
            license_id, capability, period_start, period_end, session_id,
            request_limit, expires_at, metadata, created_at, updated_at
        ) values (
            v_license_id, v_capability, v_period_start, v_period_end, v_public_session_id,
            v_request_limit, v_now + (v_session_ttl_seconds || ' seconds')::interval, coalesce(p_metadata, '{}'::jsonb), v_now, v_now
        )
        on conflict (license_id, capability, period_start, session_id) do update
           set period_end = excluded.period_end,
               state = 'active',
               request_limit = excluded.request_limit,
               expires_at = excluded.expires_at,
               metadata = public.license_capability_usage_sessions.metadata || excluded.metadata,
               updated_at = excluded.updated_at
        returning id, request_count into v_session_row_id, v_request_count;
    end if;

    select count(*)::integer into v_active_reservations
      from public.license_capability_usage_operations
     where usage_session_id = v_session_row_id
       and state = 'reserved'
       and reservation_expires_at > v_now;
    if v_request_count + v_active_reservations >= v_request_limit then
        return jsonb_build_object(
            'success', false,
            'code', 'SMART_SESSION_REQUEST_LIMIT',
            'message', '이번 추천 세션의 재시도 가능 횟수를 모두 사용했습니다.',
            'usage', jsonb_build_object('capability', v_capability, 'request_limit', v_request_limit, 'requests_remaining', 0)
        );
    end if;

    insert into public.license_capability_usage_operations (
        usage_session_id, license_id, capability, operation_id, state,
        reservation_expires_at, metadata, reserved_at, updated_at
    ) values (
        v_session_row_id, v_license_id, v_capability, v_operation_id, 'reserved',
        v_now + interval '5 minutes', coalesce(p_metadata, '{}'::jsonb), v_now, v_now
    )
    on conflict (license_id, capability, operation_id) do update
       set usage_session_id = excluded.usage_session_id,
           state = 'reserved',
           reservation_expires_at = excluded.reservation_expires_at,
           metadata = public.license_capability_usage_operations.metadata || excluded.metadata,
           reserved_at = excluded.reserved_at,
           committed_at = null,
           released_at = null,
           updated_at = excluded.updated_at;

    select count(*)::integer into v_used_count
      from public.license_capability_usage_sessions s
     where s.license_id = v_license_id
       and s.capability = v_capability
       and s.period_start = v_period_start
       and (s.request_count > 0 or s.state = 'active');

    return jsonb_build_object(
        'success', true,
        'session_id', v_public_session_id,
        'operation_id', v_operation_id,
        'usage', jsonb_build_object(
            'capability', v_capability,
            'limit', v_limit,
            'used', v_used_count,
            'remaining', greatest(v_limit - v_used_count, 0),
            'request_limit', v_request_limit,
            'requests_remaining', greatest(v_request_limit - v_request_count - v_active_reservations - 1, 0)
        )
    );
end;
$$;

do $$
begin
    if position('on conflict (license_id, capability, period_start, session_id) do update' in lower(pg_get_functiondef('public.reserve_smart_usage(text,text,text,text,text,jsonb)'::regprocedure))) = 0 then
        raise exception 'Smart usage session reactivation verification failed';
    end if;
end
$$;

commit;

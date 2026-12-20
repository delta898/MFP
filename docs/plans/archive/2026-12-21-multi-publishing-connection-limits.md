# Supabase Publishing Connection Limits

## Branch

- Branch: `codex/multi-publishing-connection-limits`
- Base/parent: `codex/multi-publishing-connections-main`
- Start date: 2026-12-21
- Status: implemented and applied to Supabase Development; awaiting review/integration

## User Need and Goal

The multi-publishing feature needs per-provider connection capacities that are administered centrally and returned by the authoritative license contract. The application must not derive counts from plan names.

## Scope

- Add per-provider connection limits to Supabase plan policy data.
- Return those limits through a verified license status contract and preserve them through the local licensing service/UI read model.
- Validate the response shape and add focused regression coverage.
- Document the contract and provide a migration for later review/application.

## Non-Goals

- Apply SQL to production Supabase.
- Implement multiple Naver or WordPress connection management, downgrade selection, or publishing destination UI in this stage.
- Change license pricing, quotas, or boolean feature flags.

## Design

- Add a separate `license_plans.publishing_connection_limits` JSONB policy object, independent of boolean `features`.
- Initial supported provider keys are `naver_blog` and `wordpress_site`; both have limits test=1, free=1, pro=3, ultra=5.
- The server license status response is the authority. The application validates supported values as non-negative safe integers and passes the result without mapping plan codes to capacities.
- Missing or malformed policy data fails closed for connection additions. Existing saved connections remain intact and the caller can present a policy-unavailable state.
- Keep plan capacity data in Supabase; do not embed capacity values in runtime code as fallback defaults.

## Decisions and Tradeoffs

- The user explicitly chose Supabase-managed limits over plan-code hardcoding.
- JSONB keeps provider-specific limits extensible while allowing one authoritative policy row per plan. The runtime will strictly validate keys and values so JSON flexibility does not weaken the contract.
- Credentials and connection records remain local to each installation; this contract supplies entitlements only.

## Affected Boundaries

- Supabase migration and `license_plans` rows.
- Licensing service status validation and API response mapping.
- License policy documentation and focused unit/SQL contract tests.

## Progress

- 2026-12-21: Created as a short-lived sub-feature of `codex/multi-publishing-connections-main` before implementation. Confirmed current license feature flags are a strict boolean contract and provider capacities need a separate field.
- 2026-12-21: Traced status data from `check_license_status` through `src/services/licensing/license-service.js` and `src/adapters/ui/account/session-license/service.js`. Remote database application remains out of scope until separately authorized.
- 2026-12-21: Added `publishing_connection_limits` policy data and an updated license status RPC migration, then passed the validated policy through licensing and account status APIs. Added focused policy, service, adapter, and migration contract tests.
- 2026-12-21: Applied the migration to BlogGenius Development only. Supabase recorded migration version `20261220235040`; the repository migration filename was aligned to that recorded version to avoid duplicate application on a later CLI push.

## Verification and Handoff

- Focused licensing and migration contract tests passed (18 tests); `git diff --check` passed.
- Development migration history and the installed RPC definition were verified after application. A real license status call was not executed because no test license credentials were used.
- Full unit suite remains a required, separately approved gate before the parent feature is merged into `dev`.
- Supabase Development was updated on 2026-12-21; Supabase Production is unchanged.
- Finalize this record before merging into the parent branch; archive it after the stage is complete.

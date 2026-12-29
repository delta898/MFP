# Multiple Naver Blog and WordPress Connections

## Branch

- Branch: `codex/multi-publishing-connections-main`
- Base/parent: `dev`
- Start date: 2026-12-21
- Status: implementation and validation complete; integration approved

## User Need and Goal

The current app supports one Naver Blog connection and one WordPress site. The user wants multiple connections of each provider, with independent limits: test/free up to 1, Pro up to 3, and Ultra up to 5 Naver Blog connections and WordPress sites respectively.

The goal is to let a user manage multiple publishing destinations without breaking existing connections, saved topics, manuscript drafts, or publishing workflows.

## Scope

- Design provider-specific connection records and plan-based capacity limits.
- Trace how a selected connection is represented from Settings through saved topics/manuscripts to publishing.
- Plan migration from the current single Naver and WordPress config entries.
- Assess the license and Supabase contract needed to expose per-provider account limits.
- Implement only after product decisions for destination selection are agreed.
- Integrate the Naver and WordPress sub-feature stages on this parent branch.

## Non-Goals

- Add providers beyond Naver Blog and WordPress.
- Change content quota accounting or publishing result semantics unless required by an agreed multi-destination behavior.
- Migrate credentials to a remote account service or cloud-sync them between devices.
- Change plan prices or existing plan feature flags.

## Initial Findings

- Core connection settings currently save one `platforms.naver` object and one `platforms.wordpress` object in local config.
- Blog topic options store provider targets such as `naver` and `wordpress`, but no destination identity.
- Supabase `license_plans` is the plan policy source. Its current `features` contract is strict booleans and has no connection limits, so numeric provider capacities need a separate Supabase-backed entitlement contract rather than app-side plan-code rules or boolean feature flags.
- Existing publishing code consumes singular runtime config values, so the selected connection must be resolved at the Application/Host boundary and passed to the provider adapter without leaking credentials into topic or manuscript records.
- Naver login status/start/logout currently use one app-level session, so selecting among multiple Naver accounts needs an account-aware session boundary or an explicit session switch before publishing.

## Decisions and Open Questions

- Agreed capacity: test/free = 1, Pro = 3, Ultra = 5, independently for Naver Blog and WordPress.
- The user chose at most one destination per provider for each post; one post can still target one Naver Blog and one WordPress site together.
- New work uses the provider's default destination automatically; users can change it per post.
- If a plan is downgraded below the current connection count, preserve all records, let the user choose which connections stay active within the new limit, and pause the excess connections.
- Develop Naver support first, then add WordPress support on top of the shared connection model.
- The user requested a separate feature branch for this work.
- Connection records and credentials remain local to the current installation, consistent with the existing settings model; cloud sync is out of scope.

## Proposed Design (Draft)

- Represent each Naver Blog and WordPress connection with a stable local ID, display name, provider identity, connection state, and provider-specific credential/config payload owned by the local Host/config boundary.
- Keep destination IDs in local topic/manuscript publishing settings; resolve credentials only at publish execution time.
- Keep one default destination per provider for a low-friction path and allow explicit destination selection for an individual post.
- Add a `publishing_connection_limits` object to Supabase `license_plans`, with provider keys `naver_blog` and `wordpress_site`; set test/free=1, Pro=3, Ultra=5 for both providers in the migration/catalog rows.
- Return `publishing_connection_limits` from the authoritative license status RPC and pass it through the licensing service. Validate each supported value as a non-negative integer and fail closed when the entitlement is missing or malformed; do not infer capacity from plan names in UI/Application code or encode a number in boolean `features`.
- Preserve the existing single connection as the initial legacy destination during migration. On downgrade, preserve all destinations and queued work; pause connections over the newly selected active limit, and require affected queued items to choose an active destination before publish.

## Affected Boundaries (Expected)

- License contract and Supabase plan catalog/RPC response.
- Settings Application and Blog Beta connection UI.
- Host-owned local config storage and credential lookup.
- Blog queue/manuscript settings and publishing Application.
- Naver browser session/account selection and WordPress publisher invocation.
- Focused tests, browser smoke, license policy documentation, and architecture documentation if ownership changes.

## Verification and Handoff

- Design stage: map current state and confirm account-selection behavior before implementation.
- Implementation stage: focused tests for licensing, migration, connection validation, queue/manuscript routing, and provider invocation; then browser smoke.
- Full unit suite approval is required before merging the parent feature branch into `dev`.
- Remote Supabase changes require a separately reviewed migration and explicit user approval before remote application.

## Sub-Feature Stages

1. Supabase-backed per-provider connection limits: `codex/multi-publishing-connection-limits` (parent: this branch), completed and merged; recorded in the [archived connection limits plan](../archive/2026-12-21-multi-publishing-connection-limits.md). This is shared foundation; no provider UI is introduced here.
2. Naver multi-account support: `codex/multi-publishing-connections-naver` (parent: this branch), recorded in [archived Naver stage plan](../archive/2026-12-21-multi-publishing-connections-01-naver.md). Completed and merged.
3. WordPress multi-site support: completed and merged; recorded in the [archived WordPress stage plan](../archive/2026-12-21-multi-publishing-connections-02-wordpress.md).

## Progress

- 2026-12-21: Created this parent feature branch from local `dev` after confirming a clean working tree. Initial code/data-flow findings and product decisions recorded; no implementation changes made.
- 2026-12-21: Split implementation into Naver first and WordPress second. The user selected one destination per provider per post, automatic provider defaults with per-post changes, and preserving/pause behavior on plan downgrades.
- 2026-12-21: Confirmed that connection records and credentials remain local to this installation. The design stage is complete; Naver is the first implementation sub-feature.
- 2026-12-21: Clarified the numeric provider limits as Supabase-owned plan data returned by the license status contract. App code must not hard-code limits by plan name.
- 2026-12-21: Started a dedicated shared entitlement sub-feature before provider-specific multi-account work; Naver remains the first provider expansion after this contract is ready.
- 2026-12-21: Merged the Supabase-backed provider limits stage into this parent branch. The migration is applied to BlogGenius Development; the Naver stage branch still needs to be refreshed from this parent before implementation.

- 2026-12-29: 쇼핑커넥트 글감 작성·수정에 네이버/워드프레스 연결 선택을 적용했다. 선택 ID는 기존 shopping options에 저장하고 대기열 실행 시 해당 연결로 전달한다. 연결 없는 기존 글감은 기존 기본 연결을 사용한다. 로컬 fixture로 연결 선택 및 발행 경로를 검증한다.
- 플랜 한도 적용 시 기본 연결을 우선 유지하고 나머지는 저장 순서대로 활성화한다. 초과 연결은 설정과 대기 글을 보존하면서 발행을 차단한다. 한도가 다시 늘면 별도로 비활성화하지 않은 연결은 재활성화된다. 한도 확인 실패 시 발행 연결은 모두 일시 중지한다.

## Integration verification

- Full unit runner: 2,697 passed, six loopback tests passed separately with listener permission, one skipped.
- npm audit reports 12 high, 13 moderate and 4 low findings. The user explicitly accepted the remaining audit risk for integration into `dev`. Dependency remediation remains follow-up work; forced breaking upgrades were not applied.

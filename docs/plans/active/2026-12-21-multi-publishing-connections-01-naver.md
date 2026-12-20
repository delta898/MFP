# Multiple Naver Blog Connections

## Branch

- Branch: `codex/multi-publishing-connections-naver`
- Base/parent: `codex/multi-publishing-connections-main`
- Start date: 2026-12-21
- Status: design and implementation preparation

## User Need and Goal

The user wants more than one Naver Blog connection, with plan capacity of one for test/free, three for Pro, and five for Ultra. The user wants Naver expanded before WordPress.

This stage introduces Naver multi-account support and the shared connection/entitlement foundation needed for the later WordPress stage.

## Scope

- Add an account-aware Naver connection model and Settings management flow.
- Resolve the selected Naver connection at post creation and publish execution.
- Support one Naver destination per post, defaulting to the provider's configured default while allowing a per-post change.
- Expose and enforce the Naver connection capacity from license entitlements.
- Preserve the existing single Naver ID as the initial destination and keep existing saved topics/manuscripts usable.
- Support plan downgrade by retaining records, letting the user select connections within the lower limit, and pausing the excess.
- Establish shared provider-neutral connection/capacity contracts only where the WordPress stage will immediately reuse them.

## Non-Goals

- Add multiple WordPress sites in this stage; that is stage 2.
- Allow one post to publish to multiple Naver accounts.
- Store provider credentials in queue or manuscript records.
- Cloud-sync credentials or move them to a remote user-account service.
- Change publishing quota accounting.

## Decisions and Tradeoffs

- Naver capacity: test/free 1, Pro 3, Ultra 5.
- One Naver account per post. New work uses the default Naver account and can override it per post.
- Plan downgrade preserves all connection data. Active connections are limited to the new entitlement; excess connections are paused rather than deleted.
- Connection records and credentials remain local to the current installation; cloud sync is out of scope.
- A queued item that points to a paused connection must select an active connection before it can publish; do not silently retarget it.
- Existing Naver connection and legacy queued work must remain usable through a deterministic migration/resolution path.
- The user requested this as the first sub-feature under `codex/multi-publishing-connections-main`.

## Initial Technical Findings

- Current Naver runtime configuration has one `NAVER_ID` projected from `platforms.naver.user_id`.
- Naver login status/start/logout currently use one app-level session. Multi-account publishing requires account-aware browser session ownership or a clear switch/reauthentication flow.
- Current post targets store `naver` as a platform name and do not include a connection ID.
- Supabase `license_plans` owns numeric connection capacity in `publishing_connection_limits`. The shared contract is implemented by prerequisite stage [Supabase limits plan](2026-12-21-multi-publishing-connection-limits.md); this branch must be refreshed from the parent after that stage merges.

## Affected Boundaries (Expected)

- Host local configuration, secret/session ownership, and account-aware runtime resolution.
- Settings Application and Settings Beta Naver connection UI.
- Blog queue/manuscript target settings and publishing Application.
- Naver Publisher adapter and account session handling.
- Supabase-backed license entitlement contract from the prerequisite sub-feature.
- Naver settings, publishing, migration, entitlement, UI contract and browser tests.

## Verification and Handoff

- Run focused account model, settings, migration, entitlement, queue/manuscript routing, and Naver publish tests.
- Run browser UI smoke after the Settings and post-selection flow is complete.
- Obtain user approval before applying any Supabase migration remotely.
- Run the full unit suite with explicit approval before merging the parent feature into `dev`.

## Progress

- 2026-12-21: Created from `codex/multi-publishing-connections-main` after the user selected the staged feature plan. No implementation changes made yet.

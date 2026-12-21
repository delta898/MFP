# Multiple Naver Blog Connections

## Branch

- Branch: `codex/multi-publishing-connections-naver`
- Base/parent: `codex/multi-publishing-connections-main`
- Start date: 2026-12-21
- Status: Naver stage implementation in review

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
- Registered Naver ID and Blog ID are immutable. Changing either means deleting the existing connection and registering a new one, so an existing connection cannot be renamed to replace its identity. Display name remains editable.
- New connection fields and the add action share one row. Per-connection active/default/login/logout/delete controls are right-aligned. This settings surface consistently labels identifiers as `ID`.
- Connection records and credentials remain local to the current installation; cloud sync is out of scope.
- A queued item that points to a paused connection must select an active connection before it can publish; do not silently retarget it.
- Existing Naver connection and legacy queued work must remain usable through a deterministic migration/resolution path.
- The user requested this as the first sub-feature under `codex/multi-publishing-connections-main`.

## Initial Technical Findings

- Current Naver runtime configuration has one `NAVER_ID` projected from `platforms.naver.user_id`.
- Naver login status/start/logout currently use one app-level session. Multi-account publishing requires account-aware browser session ownership or a clear switch/reauthentication flow.
- Current post targets store `naver` as a platform name and do not include a connection ID.
- Supabase `license_plans` owns numeric connection capacity in `publishing_connection_limits`. The shared contract is implemented by prerequisite stage [Supabase limits plan](../archive/2026-12-21-multi-publishing-connection-limits.md). This branch was fast-forwarded from the parent on 2026-12-21 to include that stage (parent HEAD `e27b20cc`).

## Detailed Design

- Represent each Naver destination with a stable local connection ID, Naver login ID, blog destination ID/URL, default/active state, and a local authentication-state file. Never put authentication state or file paths into manuscripts, queue rows, or Plugin operation inputs.
- Keep the existing `platforms.naver.user_id` and `naver_auth.json` as a legacy-compatible projection for the first/default connection. Existing work without a connection ID resolves to the default connection.
- Store connection metadata in the local structured config. Resolve an opaque connection ID at the Host/composition boundary, then provide the Naver Plugin with provider settings and session creation for that connection. The Blog Application passes only the opaque ID.
- Use the Supabase entitlement limit as the maximum active Naver connection count. Adding a connection beyond the limit is rejected. On downgrade, retain all records and require explicit active-set selection; excess records are paused and cannot be silently substituted in queued work.
- Settings Beta manages connections and per-connection login/session status. Blog Beta exposes one Naver destination selector in each relevant publish settings context; new work defaults to the configured connection.
- Keep existing browser-storage and manuscript shapes readable. Add `naverConnectionId` only as an optional non-secret target setting; missing IDs preserve legacy default behavior.

## Alternatives Considered

- A single shared login with multiple blog destinations would simplify auth but does not cover separate Naver IDs. Each connection therefore owns a separate local session.
- Storing credentials or auth paths in drafts would simplify dispatch but leak Host-owned details into product data. The application stores only the opaque connection ID.
- Silently choosing another account when a saved destination is paused could publish to the wrong blog. Publishing instead requires the user to select an active connection.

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

- 2026-12-21: Created from `codex/multi-publishing-connections-main` after the user selected the staged feature plan.
- 2026-12-21: Fast-forwarded the child branch to parent `e27b20cc`, bringing in the Supabase-backed provider connection limits.
- 2026-12-21: Traced settings, session login, Naver Plugin composition, Blog Beta publish payloads, and local draft target settings. Confirmed all currently use a single global Naver ID/session and require a Host-side resolver plus optional connection ID in the target settings.
- 2026-12-21: Added local Naver connection catalog read/save with license-based active-count enforcement, legacy single-account projection, active/default selection, and paused-record retention.
- 2026-12-21: Added per-connection local auth-state paths and login/logout/status operations. Added Settings Beta connection management and Blog Beta destination selection; manuscripts persist only the opaque connection ID, and the Naver Plugin receives that ID without auth paths or credentials.
- 2026-12-21: Focused publishing, settings, session, and manuscript tests passed; latest focused run passed 64 tests, and `npm run test:ui-settings` plus `npm run test:ui-blog-auto` passed.
- 2026-12-21: Browser smoke was attempted. The sandbox initially denied its local listener with `EPERM`; rerunning with loopback access failed in the dashboard navigation check (`getComputedStyle` received a non-Element) before reaching the Settings/Blog flow. UI interaction remains for user review.
- 2026-12-21: Updated Settings Beta connection management per user direction: registered Naver ID and Blog ID are read-only and enforced immutable by the settings application; display name remains editable; connections can be deleted with confirmation; add fields and action share a row; connection controls align right; labels use `ID` consistently. Add/delete failures restore the previous local list state. Focused connection settings tests pass (4 tests), and `git diff --check` passes.
- 2026-12-21: Aligned the connection-save button to the right. Diagnosed the reported account-login error: `ui-api-runtime` destructured but did not forward the account-aware login/status/logout functions into product API dependencies, causing the service's explicit unavailable fallback to run. Forwarded the functions and added a composition regression test. Focused connection and composition tests pass (6 tests); JavaScript syntax check and `git diff --check` pass.
- 2026-12-21: Investigated the report that saving connection settings appeared to log accounts out. The save endpoint only writes connection metadata and does not touch auth files; the UI redraw dropped the in-memory login status and rendered fallback text. Preserved each existing connection's login status when applying the save response. Focused six-test suite, syntax check, and diff check pass.
- 2026-12-21: Replaced the raw auth-file message with the user-facing `로그인 완료` status. Connection rows now disable Login after success and disable Logout unless logged in; both are disabled while login is running, and a failed login restores the retry action. Focused session, settings, and composition tests pass (11 tests); syntax and diff checks pass.
- 2026-12-21: Replaced the redundant footer hint with compact Naver connection cards. Each card shows editable display name and login status in its heading, both IDs as secondary text, and active/default/login/logout/delete controls in a compact action row. Focused session/settings/composition tests (11), Settings API smoke, JS syntax, and diff checks pass. Final visual acceptance remains with the user.
- 2026-12-21: User feedback showed the first card pass was still too tall and the name input lacked the shared settings-field class. Changed each desktop card to a single horizontal row with an inline display-name input, compact IDs/status, and right-side controls; retained a stacked mobile layout. Removed the redundant footer note. The Settings API smoke, 11 focused tests, syntax check, and diff check pass; visual acceptance remains pending.
- 2026-12-21: Updated Blog Beta's Naver destination picker to show only connection display names (falling back to Blog ID when no name is set), and wrapped the select in the shared `ui-select-shell` standard control. Blog auto API smoke, 45 focused manuscript/publishing tests, syntax check, and diff check pass.
- 2026-12-21: Unified Blog Beta's destination picker area under the target radios. Selecting Naver, WordPress, or Site now reveals its corresponding connection/site control in the same area; the site refresh action remains available only for Site. WordPress currently shows its configured single destination, leaving the shared area ready for its later multi-connection list.
- 2026-12-21: User screenshot review showed the destination control wrapping onto a separate row. Reworked the picker so it sits inline after the target radios (including immediately to the right of Site when selected); the Blog auto API smoke, JavaScript syntax check, and diff check pass. Added follow-up work for multi-connection sources in Blog auto-share and Card News to `docs/backlog.md`.
- 2026-12-21: Clarified the UX with the user: there must be exactly one destination dropdown to the right of the platform radio choices, with its option list switched for Naver, WordPress, or Site. Implemented the shared dropdown while retaining provider/site backing selections for existing publish payload and site metadata behavior. Blog auto API smoke and 45 manuscript/publishing tests pass; JS syntax and diff checks pass. Browser smoke can launch with loopback permission but still stops at the existing Dashboard navigation check (`getComputedStyle` receives a non-Element) before reaching Blog settings.
- 2026-12-21: Completed focused settings/session/publishing verification and committed the Naver connection work. Browser smoke remains blocked by the pre-existing Dashboard navigation failure before this feature's flow is reached. Follow-up: safely remove a deleted connection's local auth file only after its metadata save succeeds; current logout lookup cannot resolve a deleted ID after config persistence. This cleanup is intentionally separate from the WordPress multi-connection stage.

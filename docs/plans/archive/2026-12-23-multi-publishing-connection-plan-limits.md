# Multi-Publishing Connection Plan Limits

## Branch

- Branch: `codex/multi-publishing-connections-plan-limits`
- Base/parent: `codex/multi-publishing-connections-main` (`f98fb8b0`)
- Start date: 2026-12-23
- Status: implementation complete; focused and browser smoke verification passed

## User Need and Goal

When a plan is downgraded, the Settings Beta connection list can show more active publishing connections than the new plan permits. Adding another connection may leave a visible row even though the UI reports a limit error. Make connection limits predictable and prevent new usage beyond the current plan without silently deleting or disabling saved connections.

## Scope

- Apply plan limits to active Naver Blog and WordPress connections.
- Use the current publishing limits: Free/Test allow one active connection; Pro allows three.
- Preserve existing connection records and active states when a plan is downgraded.
- While existing active connections exceed a downgraded plan's limit, prevent adding connections or activating more; let the user deactivate existing connections to return within the limit.
- Block adding a connection before it appears in the list when the active limit is full, and retain the entered form values while explaining the next step.
- Keep server-side validation authoritative and aligned with Settings Beta behavior.
- In the account plan feature list, omit the trend collection row and show the Naver Blog and WordPress connection capacities from the current license response.

## Explicit Non-Goals

- Deleting, resetting, or silently deactivating saved connections during a plan change.
- Changing credentials, publishing target selection, or the number of stored inactive connections except where required to enforce the agreed add/activate behavior.
- Plan catalog, pricing, license, or release version changes.
- Merging this branch into `dev` or publishing changes.

## Decisions Made with the User

- Connection usage limits count active connections.
- Free and Test plans allow one active connection; Pro allows three.
- On downgrade, preserve existing connections and their current active states rather than silently changing them.
- If existing active connections exceed the new limit, show the overage and require the user to deactivate connections before adding or activating another one. Plan upgrades allow more active slots up to the new limit.

## Proposed Design and Boundaries

- Keep plan limits in the existing licensing/capability contract and connection settings Applications; avoid duplicating plan policy in UI-only checks.
- Settings UI may give immediate feedback, but the settings Application remains authoritative for validation.
- Permit safe settings saves that preserve or reduce an existing over-limit active set so users can resolve a downgrade; do not accept new connections or increased active usage while over limit.
- Preserve submitted input in the UI when a limit check rejects an add.

## Implementation Stages

1. Trace how licensing supplies active connection limits and how Naver/WordPress Settings UI and Applications add, activate, deactivate, and save connections.
2. Define server validation for normal, at-limit, and downgrade-overage cases, with focused tests.
3. Align Naver and WordPress add/activate UI behavior and preserve form input on rejection.
4. Run focused tests and UI settings smoke; document results and manual review needs.

## Verification Plan

- Focused Naver and WordPress settings Application tests for plan limits, downgrade overage, deactivate-to-resolve, and no accidental config mutation on rejected operations.
- UI settings smoke and syntax/diff checks.
- No full suite unless later needed for a dev merge; request explicit approval before that broad gate.

## Progress

- 2026-12-23: Created this sub-feature from the multi-publishing parent after the user agreed to active-connection limits and downgrade-overage behavior.
- 2026-12-23: Added server-side downgrade-overage handling for Naver and WordPress: existing records remain intact, and users can deactivate in multiple saves until within limit; rejected additions or activations cannot increase usage.
- 2026-12-23: Added UI limit checks for both providers and fixed Naver add rollback to use immutable list replacement, so rejected saves remove the optimistic row while retaining form input.
- 2026-12-23: Updated Account > Included Features to remove the trend collection entry and show per-provider blog connection capacities from the license entitlement response; added account overview assertions for the labels and counts.
- 2026-12-23: Dashboard connection status now renders one dot per slot (up to the larger of plan limit and saved connections), with green for ready active connections, amber for login/verification attention, red for failed verification, gray for saved inactive connections, and pale gray for unused slots. Hover/focus tooltip reports active count, maximum, and status counts.
- 2026-12-23: Added browser fixture coverage for Naver active/expired/empty slots and WordPress active/inactive/empty slots. Corrected the browser smoke test's stale hidden Naver field selector so the full smoke could reach and verify dashboard behavior. `npm run test:ui-browser` now passes.
- 2026-12-23: Unified Naver and WordPress slot hover/focus copy and ordering: active/maximum, normal, attention, failed, inactive, and unconnected counts. Removed provider-specific verification messages and timestamps from these two tooltips. Browser smoke asserts both channels use the same information schema and passes.
- 2026-12-23: Focused settings Application tests (10/10), `npm run test:ui-settings`, `node --check ui/scripts/features/settings/shell.js`, and `git diff --check` passed. Browser smoke was attempted with loopback access and stopped at the pre-existing dashboard phase error in `scripts/test-ui-browser-smoke.js:2635` (`getComputedStyle` received a non-Element), before reaching Settings Beta.
- Manual review still needed: downgrade with 2+ active Naver and WordPress connections, deactivate progressively, verify new add is blocked without clearing form values, and verify Pro capacity allows up to three active connections.

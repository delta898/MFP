# WordPress Multi-Connection Support

## Branch

- Branch: `codex/multi-publishing-connections-wordpress`
- Base/parent: `codex/multi-publishing-connections-main` (HEAD `23a0dd58` at branch creation)
- Start date: 2026-12-21
- Status: implementation complete; reviewed and ready to merge into the parent feature branch

## User Need and Goal

The user wants WordPress publishing to support multiple configured destinations, following the completed Naver multi-connection UX: one provider-aware destination selector in Blog Beta and connection management in Settings Beta. The destination selector should occupy the existing shared target-picker area and show the list for the selected publishing platform.

## Proposed Scope

- Support multiple WordPress site/user connections within the existing plan-based active connection limit.
- Preserve a deterministic path from the current single WordPress configuration to a legacy/default connection.
- Manage each connection's active/default state, connection check, credential changes, and deletion in Settings Beta; show the site URL as read-only identity text.
- Resolve an opaque WordPress connection ID at the Host/composition boundary; keep application passwords and transport details Host-owned.
- Reuse the shared Blog Beta destination dropdown so selecting WordPress displays its available connections in the same area used by Naver and Site.
- Keep existing publishing and queued work behavior compatible when no connection ID is stored.
- Evaluate Blog automatic-share and Card News source selection, plus Blog Related Posts source behavior, as follow-up scope; their source models are currently global/single-provider oriented.

## Explicit Non-Goals (Initial Proposal)

- Adding WordPress OAuth or browser login flows.
- Passing WordPress application passwords through Application or Plugin operation inputs.
- Cloud synchronization of local connection records or credentials.
- Changing publishing source selection for Blog automatic share, Card News, or Related Posts in this stage unless the user expands scope.
- Version changes, release preparation, or publishing/deployment.

## Initial Findings

- Existing WordPress publishing uses `WORDPRESS_URL`, `WORDPRESS_USER_ID`, and `WORDPRESS_APP_PASSWORD` as one global connection.
- Runtime Plugin composition obtains WordPress credentials from Host configuration; preserve this ownership boundary.
- The shared publishing connection limit contract already includes `wordpress_site`.
- Blog Beta now has one provider-aware target picker. Naver connections are shown there; WordPress currently projects its existing single destination.
- The reusable connection catalog and completed Naver stage are on the parent branch.
- Current Blog auto-share/Card News source settings do not yet consume provider connection IDs; Related Posts behavior is recorded in `docs/backlog.md`.

## Decisions Needed Before Implementation

- Stable WordPress connection identity: likely canonical site URL + WordPress user ID, with a generated opaque local ID for routing. Confirm whether changing either identity field should require delete/re-add, matching Naver's immutable login/blog IDs.
- Legacy migration: treat the current global WordPress site/user/password as the first connection and keep the password only in Host config. Confirm whether the old single-connection fields remain as a compatibility projection during this unreleased feature.
- Connection verification: use the existing WordPress REST connection inspection path per selected connection and keep the last valid configured state when a check fails.
- Deletion cleanup: remove any per-connection Host credential material only after metadata persistence succeeds; define an explicit cleanup result for local credential storage.
- Scope boundary: determine whether automatic share, Card News, and Related Posts stay as follow-ups or are needed for the first WordPress multi-connection slice.

## Decisions Made with the User

- Reuse the Naver connection management and compact-card visual pattern, while keeping WordPress credential verification and storage as a distinct flow.
- Preserve the current single WordPress configuration as a legacy/default connection.
- Keep each connection's site URL fixed; allow WordPress user ID and app password to be edited independently, with both fields optional in the edit form and the saved user ID always required. For Naver, keep login/blog IDs immutable and display the login ID as read-only.
- Store WordPress app passwords in Host configuration only. Settings reads and Plugin/Application inputs expose no secret; operations receive only the opaque connection ID.
- Keep Blog automatic-share, Card News, and Related Posts source selection out of this stage and track them in the existing backlog.

## Affected Boundaries (Expected)

- Host configuration, local secret storage, and WordPress connection resolution.
- Publishing connection Service contract and Settings Application/Settings Beta.
- WordPress Plugin adapter/Host composition for per-connection credentials.
- Blog manuscript target and publishing Application for optional opaque connection IDs.
- Blog Beta destination selector, tests, and relevant engineering docs.

## Stages

1. Confirm identity, legacy compatibility, secret storage, deletion, and source-selection scope with the user.
2. Implement connection catalog persistence and plan-limit enforcement at the Application/service boundary.
3. Add per-connection Host-owned credential lookup and adapt WordPress inspect/publish composition.
4. Extend Blog Beta publishing target persistence and the shared dropdown to select WordPress connections.
5. Add focused unit/UI contract coverage and run the relevant browser smoke once the flow is reviewable.
6. Update the development record and hand off manual UI validation; do not merge into `dev` without the required full suite approval.

## Verification Plan

- Focused connection catalog, settings, credential lookup, WordPress inspect/publish, and Blog target tests.
- Settings UI contract and Blog Beta API/UI smoke covering provider switching and selected WordPress connection persistence.
- Browser smoke after the composed UI flow is complete. Record any existing Dashboard smoke failure separately from this feature.
- No remote WordPress publish or production mutation for tests; use fixtures/mocks.

## Progress

- 2026-12-21: Created the feature branch from the parent after the Naver multi-connection stage was merged. Recorded the initial design and open decisions before implementation.
- 2026-12-23: Implemented WordPress connection catalog read/save with legacy projection, plan-limit enforcement, immutable site identity, independently editable user ID and app password, per-connection Host-owned app passwords, and safe response redaction. Added the dedicated Settings API and compact connection management UI with active/default controls, deletion, credential changes, and per-connection REST verification.
- 2026-12-23: Routed connection IDs through Blog Beta manuscript settings and WordPress publishing. WordPress Plugin operations now receive only the opaque ID and resolve credentials through the Host callback; direct secret-bearing Plugin operation inputs were removed.
- 2026-12-23: Focused Plugin, settings, manuscript, publishing, session-license, and composition tests pass (85 tests). `npm run test:ui-blog-auto` and `npm run test:ui-settings` pass. Browser smoke reaches the app but fails at the existing Dashboard navigation check (`getComputedStyle` receives a non-Element) before this feature flow; manual UI review remains pending.
- 2026-12-23: Follow-up UI work makes the Naver login ID read-only and clarifies the WordPress credential editor. WordPress verification status now reloads from the persisted credential-signature store after restart. Review also found and fixed handling for a stale WordPress connection ID so a failed check cannot overwrite the default account's verification record.
- 2026-12-23: Final sub-feature checks passed: 29 focused session, publishing, and connection tests; `npm run test:ui-settings`; syntax checks; and `git diff --check`. Browser smoke remains blocked by the pre-existing Dashboard navigation error described above; final visual acceptance remains with the user.

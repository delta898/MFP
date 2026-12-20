# Automatic Opening and Ending by Blog Development Style

## Branch

- Branch: `codex/auto-compose-opening-ending`
- Base/parent: `dev`
- Start date: 2026-12-21
- Status: design and implementation in progress

## User Need and Goal

The blog writing profile currently asks users to choose body length, opening style, development style, and ending style. The user wants fewer choices and expects the selected development style and the article context to determine a coherent opening and ending automatically.

The goal is to keep meaningful user control over length and the overall development style while letting the writing system choose a fitting opening and ending from the topic, user material, and instructions.

## Scope

- Review profile, settings UI, per-post overrides, prompt composition, persistence, and reference-style analysis paths.
- Design and implement automatic opening and ending selection based on the selected development style and article context.
- Keep per-post and profile behavior consistent, including previously saved profile and queue values.
- Update focused tests and `docs/features/blog-writing-strategy.md`.

## Non-Goals

- Redesign title generation, keyword strategy, length presets, image planning, or writing-style controls.
- Change search/discovery writing strategy behavior.
- Bump the product version, release, or update remote Supabase data.

## Proposed Direction

Keep body length as an independent choice. Make opening and ending automatic in the simple path and select them together with the development style. Preserve manual fine-tuning only if it can be kept behind a clear, secondary control without making the default flow noisy.

The automatic choice should remain flexible: information-sharing writing may begin with a direct answer and end with a compact takeaway or practical next step; experience-review writing may begin with a grounded scene and end with a personal judgment. These are guidance examples, not fixed pairings. Topic, source material, and explicit user instructions remain authoritative.

## Decisions

- The user approved reducing the visible composition choices and requested this work on a separate feature branch.
- The preceding `dev` work adding the `정보 공유형` development style was committed as `c09e8357` before this branch was created.
- The user chose to transition previously saved opening and ending values to automatic selection.
- Preserve the existing profile schema and unrelated profile values. Normalize legacy profile values to `auto` when read and persist the automatic defaults.
- Keep old queued-post values readable at the application boundary and normalize them to `auto`; the controls are removed from per-post UI.
- Opening and ending remain context-sensitive prompt choices guided by development style and source material, not fixed one-to-one pairings.

## Affected Boundaries

- Product policy: `src/services/content-writing/` and `src/applications/blog/writing/`
- Settings and Blog Beta presentation: `ui/partials/views/` and `ui/scripts/features/`
- Style-reference analyzer: `src/applications/settings/writing-profile/`
- Canonical feature documentation: `docs/features/blog-writing-strategy.md`

## Verification and Handoff

- Focused profile, prompt, reference-analyzer, and UI contract tests are expected.
- Run the browser smoke once after the user-facing flow is complete.
- Full unit suite is not a default sub-feature-to-parent gate; obtain approval if later required by the integration target.
- Manual UI acceptance remains with the user unless they request assistance.

## Progress

- 2026-12-21: Removed opening and ending selectors from settings and per-post composition. Profile and override normalization now use automatic values, including legacy queue values, while preserving other profile and topic settings. Added context-sensitive prompt guidance and updated feature documentation.
- 2026-12-21: Focused tests passed (135 tests across profile, prompt, persistence, topic options, analyzer, and UI contracts). Browser UI smoke passed with 573 fixture requests and no page errors. Manual visual acceptance remains with the user.

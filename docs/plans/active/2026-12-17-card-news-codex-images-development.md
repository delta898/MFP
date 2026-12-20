# Card News Codex Image Provider

- Branch: `codex/card-news-codex-images`
- Start date: 2026-12-17
- Base/parent branch: `dev` (user-directed integration target)
- Status: Implementation and full unit suite complete; ready for merge review

## User need and goal

When Codex is installed and its ChatGPT account is connected under Settings → AI, show Codex image models in the Card News image model list and allow Card News image generation to use them, independently of which provider is selected for the global writing/image roles.

## Scope

- Reuse the existing Host-owned Codex CLI installation, account state, and model catalog; do not add a Card News-specific login or credentials store.
- Expose CLI-supported Codex models in Card News image choices when the shared account is connected.
- Route Card News image generation through the shared AI Generation service and Codex CLI transport.
- Preserve KIE and other API-key provider listing and verification behavior.
- Keep Card News model choice local to its existing per-browser selection; do not change the global image model.

## Non-goals

- Codex for Card News text/outline generation; Card News text continues using the configured writing model.
- Persist a second Card News-only Codex model profile or credentials.
- Change non-AI connection verification trust windows.

## Design

Card News currently lists only verified, credential-backed image profiles. That correctly excludes Codex because it has no API key, but it also means a connected Codex account cannot be selected. Add a narrow Codex path that reads status and supported models from the existing Codex runtime. The account connection remains shared with Settings → AI. The Card News model picker offers CLI-supported models once that shared account is connected and the CLI model list is available; it does not require Codex to be the globally selected writing or image role.

A selected Codex model is passed to the shared AI Generation service by provider/model identity only. The Codex runtime owns credentials and process execution. Ensure the shared AI Generation model resolver can recognize the runtime-discovered model even if it is not the globally selected text/image role. Existing API-key providers continue to require their current verification record and profile. Card News text generation remains on the global writing model.

AI model verification records do not expire by age. A changed signed provider/model/credential identity or a definitive authentication, permission, or credit failure invalidates the matching record. Transient network, rate-limit, and provider availability failures preserve prior success.

## Affected boundaries

- Card News Application: include Codex choices and validate selection using account/model readiness.
- API composition and Host: expose shared Codex runtime status and model discovery to Card News without exposing credentials.
- Shared AI Generation: resolve runtime-discovered Codex image models for this operation.
- Card News UI: reuse the current model-choice storage and display.

## Verification and remaining risks

- Confirm no Codex choices while CLI is missing or account disconnected; choices appear after successful Settings AI connection.
- Confirm selected model reaches Codex image generation as identity only, and global image model remains unchanged.
- Confirm KIE remains available only under its existing API-key and verification gates.
- Static syntax checks and `git diff --check` passed. Automated tests and paid generation were not run. User visual acceptance remains pending.
- User visual acceptance remains required for the Card News selector and generation flow.

## Progress

- User clarified that Card News should reuse a normally connected Codex account from Settings → AI; it must not require Codex to be the selected global image role.
- Added Codex image choices to Card News's verified-model list only when the shared CLI is connected and returns supported models. Existing provider credential/verification filtering remains as-is.
- Card News selection validation now checks shared Codex account status and the current CLI model list, then passes provider/model/transport only to shared AI Generation. Codex's cached CLI models are included in the shared image model resolver so selected models can execute without changing global image configuration.
- Static verification: `node --check` passed for the changed Card News Application, controller, API composition, Blog Beta composition, and Codex runtime; `git diff --check` passed. Automated tests and paid generation were not run. Browser acceptance remains pending.
- User approved removing the seven-day AI verification trust window. Definitive-failure invalidation is implemented centrally in shared AI Generation so failures from any feature can clear the matching record; transient failures preserve prior success. Manual Settings verification failures follow the same rule.
- KIE's account-credit verification now treats a zero or negative balance as a definitive billing failure (HTTP-style status 402 internally), so a no-credit account is not marked valid at initial check.
- Final static verification passed for the changed JavaScript modules and test syntax, plus `git diff --check`. No automated tests were run; they were not requested. All changes remain uncommitted on this feature branch.

## Follow-up: Blog Beta model selection

- User approved separate Text Model and Image Model selectors beside the Blog Beta topic save/generate actions. Options come from configured and verified Settings → AI profiles, plus current Codex CLI models when the shared account is connected.
- Persist only provider/model identity in browser local storage. Resolve each selection against Host-owned configuration on the server; never send credentials to the browser or accept arbitrary model IDs.
- Apply the selected Text Model to manuscript and image-prompt text generation, and the Image Model to manuscript and later image generation/editing operations. Do not change Settings → AI defaults.
- Static syntax checks passed for the changed server/UI JavaScript modules and `git diff --check` passed. Automated tests and browser smoke were not run. User visual acceptance remains outstanding.
- Follow-up diagnosis: Blog Beta's route adapter omitted the new `selectableAiModels` service, so its endpoint returned an empty list while Card News used the shared service. The adapter now forwards it. Blog Beta expands the verified provider catalog like Card News and presents Text/Image model choices as compact disclosure controls with provider and model selectors inside. Provider order follows Settings → AI, with no empty “select provider” item. Only provider/model identity is persisted locally. Verification and UI acceptance are pending.
- Smart Usage follow-up: Development Postgres logs confirmed repeated unique-key failures in `reserve_smart_usage` when an expired keyword-discovery session was inserted again. The replacement migration reactivates the existing `(license, capability, period, session)` row with `ON CONFLICT`, preserving its request count. Applied to the Development Supabase project; Production was not changed.

## Follow-up: Blog Beta manuscript writing (2026-12-19)

- The user reported that the first keyword was used less often than the second and that the editor reversed the pair. The search prompt let the model choose a different main keyword and capped it at four mentions regardless of length. The editor preferred the model's list immediately after generation.
- Agreed scope: use the first supplied keyword as primary in both search and feed writing. Keep the author's voice, factual experience and natural transitions ahead of frequency targets. Use separate guidance by strategy and length, including automatic composition. Keep keyword discovery for empty input.
- Plan: update the shared blog writing contract, the two strategy prompts and the Blog Beta counter. Verify the composed prompts and editor with fixtures. No automatic rewrites, extra model calls or changes to publishing.
- Implemented the shared priority and prose rules, separate length-based guidance for search and feed, and an input-first counter with generated keywords as the fallback. The [writing strategy guide](../../features/blog-writing-strategy.md) records the targets and counting rules.
- 35 focused tests passed. The posting tests initially lacked a runtime environment and passed with the project test runner's development setting. The user chose to handle further testing, so browser verification was stopped without a confirmed result. No live AI generation was run. Actual prose, keyword distribution and the editor display remain for user review.

## Follow-up: Blog title quality (2026-12-19)

- The user wants natural titles that identify the subject, make the main keyword easy to see and give people a reason to read. The existing feed prompt required several forms of withholding information. The recommendation prompt had separate rules for keyword placement, length and curiosity.
- Plan to share title guidance between manuscript generation and title recommendations within Blog Writing. Preserve the user's exact title, strategy choice, response formats and number of AI calls. Keep the question or experience in the title consistent with what the article can support. Testing remains with the user.
- Implemented shared title rules for search, feed and balanced recommendations. Auto-generated titles favor a concrete subject and a supportable detail. A supplied title skips creative title guidance entirely. The recommendation dialog still supplies only the topic and selected keywords. No extra manuscript data is sent.
- Updated the strategy guide and related prompt contract tests. Per the user's request, the title changes have not been tested. The earlier 35 passes predate this change. No ranking or traffic measurements were taken.

## Follow-up: Blog Beta generation preview (2026-12-19)

- The user wants the existing progress status to remain while the viewport moves to the preview. The complete manuscript should appear when text generation finishes; generated images should appear in their corresponding manuscript slots as each image finishes. Token-level text streaming is not intended.
- Keep manuscript persistence after all generation is complete. Surface intermediate output from the in-memory generation operation only. On failure or cancellation, restore the previous valid preview. Use revision-aware polling so image data is sent only when a preview changes.
- Implemented operation preview snapshots, manuscript-first and per-image preview updates, and automatic focus/scroll to Blog Beta's preview. Automated and browser tests are left to the user as requested; no tests or app interaction were run.

## Blog Beta preview during generation (2026-12-20)

- The user approved showing the current stage and image number in the sticky preview bar while keeping the detailed status and cancellation at the top. Show keyword counts once the manuscript arrives. Hide both title and body lengths until generation finishes.
- Keep the selected tab available for reading and copying. Isolate provisional content from the editable draft, its save requests and publishing settings. On cancellation or failure, return to the original tab and manuscript.
- Reserve space for each generated image, replacing only the affected placeholder when its result arrives. The prompt-only workflow keeps its existing behavior.
- Implemented a read-only workspace for Block, Markdown and View. Generation opens the preview, and the status panel's return button reopens it on demand. The sticky bar shows progress and the incoming manuscript's keyword counts. On success the selected tab stays open and the editable manuscript supplies the final counts. The UI uses the visible paragraph to preserve the reading position where possible.
- Preview snapshots carry the generated keywords and each image's status. The UI updates image slots independently and defers publishing restrictions to the saved manuscript. Temporary previews are released on completion, failure and cancellation.
- Updated the existing quick-flow and browser smoke expectations for the new focus, tab and progress behavior. JavaScript syntax checks and `git diff --check` passed. Automated tests, live AI generation and visual checks remain with the user. The changes are uncommitted.

## AI model catalog and generation verification (2026-12-21)

- Raised the app version to `0.7.5-dev1`, added Gemini Helium and KIE image model catalog entries, and corrected GPT Image 2.6 catalog keys so the KIE dropdown can display Sunburst, Flare and Economy. Development catalog version 3 was published and read back from the Development Supabase project; Production was not changed.
- Full-suite failures exposed stale async-start and credential-verification fixtures, an actual direct manuscript generation adapter mismatch, and stale migration/CSS/UI/inventory contracts. Updated tests and inventory; adapted direct manuscript generation to the Blog execution lease for cancellation, stage/progress reporting and finalization. Aligned the settings breakpoint with the shared 640px token.
- Full-suite failures exposed stale async-start and credential-verification fixtures, an actual direct manuscript generation adapter mismatch, and stale migration/CSS/UI/inventory contracts. Updated tests and inventory; adapted direct manuscript generation to the Blog execution lease for cancellation, stage/progress reporting and finalization. Aligned the settings breakpoint with the shared 640px token.
- Focused verification passed (related UI, settings, card-news, generation, release-artifact and environment inventory tests). Final full unit run: 481 test files, 2,652 passed, 0 failed. Browser UI smoke passed with 578 fixture requests after aligning two stale expectations with current navigation and WordPress draft-save behavior. `npm audit` could not reach `registry.npmjs.org` in this environment; the unit suite ran directly. Live AI generation and visual acceptance remain with the user.

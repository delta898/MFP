# Blog Tags and AI Model Catalog Development Record

- Branch: `codex/blog-tags-ai-model-catalog`
- Base/parent branch: `dev`
- Start date: 2026-12-09
- Status: Implemented and merged to `dev`; Development/Production catalog SQL application remains pending

## User need and scope

Improve Blog Beta blog hashtags so generated posts contain at least 10 tags and no tag contains whitespace. Refresh the Google and KIE AI model catalogs for Nano Banana 3, Gemini 4 Carbon/Hydrogen/Neon, GPT-6.2 Astra/Sol, Kimi K3.1 Pro, GPT Image 2.6, and Seedream 5.5; hide Gemini 4 Argon entries in line with provider deprecation.

## Non-goals

- No release, push, production catalog execution, or deployment.
- No unrelated product surface changes.
- Do not remove provider-routed models whose identifiers and transport are distinct from Google's direct Gemini API model.

## Design and affected boundaries

- Blog Beta policy remains in `src/applications/blog/writing/prompts/contract.md`; post hashtag normalization remains in the Blog Posting Application.
- Google and KIE catalog changes are operator SQL under `supabase/operations/ai/`, following the Development/Production catalog snapshot workflow. KIE Neon uses a fixed Gateway-owned chat route; KIE image models use the existing async job protocol with model-specific request field mapping.
- Preserve existing output and stored compatibility where possible; enforce space-free generated tag values at the application boundary.

## Decisions

- User approved the requested changes and then explicitly requested a separate feature branch.
- Set the blog hashtag instruction to a minimum of 10, targeting 10–12; normalization removes whitespace inside each tag.
- Include Nano Banana 3 and Gemini 4 Neon in the Google catalog after checking official AI Studio model documentation.
- After KIE catalog confirmation, include Gemini 4 Neon, GPT-6.2 Astra/Sol, Kimi K3.1 Pro, Nano Banana 3, GPT Image 2.6 Flare/Sunburst, and Seedream 5.5. Model names omit the provider suffix because the provider is selected separately in Settings. Neon is chat-only and uses KIE’s documented fixed model endpoint; GPT-6.2 and Kimi use the existing Responses transports.
- Add KIE Gemini 4 Carbon and Hydrogen alongside Neon, using the provider-documented OpenAI-compatible chat IDs and the shared KIE Gemini chat transport. Keep Argon excluded per the existing decision.
- Hide all Argon entries from the selectable catalog, including KIE-routed aliases, in line with the user's request to exclude Argon. Keep their existing records resolvable for stored selections.

## Progress

- 2026-12-09: Initial audit found Blog Beta requested 5–8 hashtags while the application allowed up to 20 and split whitespace into separate tokens. Existing Google catalog scripts include Gemini 4 Carbon and direct Argon; no Neon or Nano Banana 3 catalog entry was found.
- 2026-12-09: The user provided the official AI Studio models page. It confirms Nano Banana 3 endpoint `gemini-nano-banana-3`, Gemini 4 Neon endpoint `gemini-4-neon`, and states that Argon leaves AI Studio selection on December 15, 2026 while API requests auto-route to Carbon rates.
- 2026-12-09: Updated Blog Beta's writing prompt to request at least 10 tags (target 10–12) without whitespace, and changed posting normalization to remove all whitespace within each tag.
- 2026-12-09: Prepared Development and Production catalog operator SQL to hide all Argon model entries, prioritize Carbon and Nano Banana 3, and add Gemini 4 Neon and Nano Banana 3. Added both SQL files to `supabase/inventory.json`; no remote catalog was changed.
- 2026-12-09: The first Development SQL run stopped because Neon or Nano Banana 3 already existed in the source catalog. Reworked both scripts to update existing entries, append only missing entries, and return a post-publish verification table. The failed transaction did not reach `COMMIT`.
- 2026-12-09: User set the catalog minimum app version to `0.7.4` and confirmed Development is already updated. Updated both operator scripts so their payload and row minimum version, source compatibility selection, and verification use `0.7.4`; do not rerun the Development script against the already-updated catalog.
- 2026-12-09: User approved adding current KIE models. Official KIE docs confirm Gemini 4 Neon is chat-only on `/gemini-4-neon-openai/v1/chat/completions`; GPT-6.2 Astra/Sol use the existing `/codex/v1/responses` route; KIE Nano Banana 3, GPT Image 2.6 Flare/Sunburst, and Seedream 5.5 use image task endpoints and documented request fields. Added Gateway route registration for Neon and model-specific KIE image inputs, with focused request-shape tests. Catalog scripts cover these KIE entries and remain gated at minimum app version `0.7.4`.
- 2026-12-09: Confirmed KIE's model documentation for [Nano Banana 3](https://docs.kie.ai/market/google/nano-banana-3), [GPT Image 2.6](https://kie.ai/gpt-image-2-6), and [Seedream 5.5](https://kie.ai/seedream-5-5). Nano Banana 3 supports 1K–8K and variable output MIME; current shared size options expose 1K/2K. GPT Image 2.6 sends `resolution` and supports 1K/2K/4K. Seedream 5.5 sends `size` and supports 1K/1.5K/2K/3K.
- 2026-12-09: Removed the redundant `(KIE)` suffix from KIE catalog model display names after confirming Settings already selects the provider separately. Added Kimi K3.1 Pro (`kimi-k3-1-pro`) using the documented OpenAI Responses endpoint; it supports image input and reasoning levels low/high/max. Updated both catalog operators and route-shape/catalog tests. No remote catalog changes were applied by this work.
- 2026-12-09: The user reported that the OpenAI model list order had become inconsistent. Compared the refresh SQL with the November ordering operator and found that the new catalog copied sort values without assigning a stable order to GPT-6.2. Updated both operators to apply a consistent catalog rule across providers: preserve the existing provider grouping, then sort each provider’s families and versions explicitly; order OpenAI GPT and GPT Image versions newest-first, Anthropic Claude tiers consistently, and KIE text/image families by family then newest version. Added explicit sort values for newly added KIE models and included the full ordering data in the verification query. Development uses catalog version `2026-12-09-ai-model-refresh-development-3` because the prior version key was already registered.
- 2026-12-09: The user requested KIE Gemini 4 Carbon and Hydrogen. KIE docs confirm OpenAI-compatible IDs `gemini-4-carbon-openai` and `gemini-4-hydrogen-openai`, chat-only support, and the fixed `/{model_id}/v1/chat/completions` path. Generalized the KIE Neon route to a shared Gemini chat transport, added the two models to both catalog scripts and ordering verification, and advanced Development catalog version to `2026-12-09-ai-model-refresh-development-4` so the previously run Development scripts are not reused.

## Verification and handoff

- Focused Blog Posting and prompt tests pass (10 tests); AI Gateway catalog, transport, and provider adapter tests pass (52 tests); Supabase inventory contract tests pass (14 tests); syntax and `git diff --check` pass.
- 2026-12-10: Fixed a full-suite contract test that still expected 5–8 hashtags. Full unit run completed with 2,637 passing, 0 failing, and 1 existing skipped test; six loopback-listener cases were excluded because the sandbox returned `listen EPERM` (two Trends API cases, three Astro preview cases, and one Axios local-fixture case). The standard `npm run test:unit` pretest could not complete `npm audit` because `registry.npmjs.org` failed DNS resolution; the approved unit runner was executed directly. Focused AI Gateway (52), Settings UI contract (15), and writing-profile prompt tests (4) pass.
- Operator follow-up: the refreshed Development SQL uses catalog version `2026-12-09-ai-model-refresh-development-4` and should be applied only after confirming the current Development catalog version; then verify the KIE entries before applying the Production SQL. Neither operator SQL was executed during this work. User acceptance: generate a Blog Beta post and confirm at least 10 distinct hashtags with no spaces inside a tag.
- Catalog SQL is prepared for operator review only; no remote catalog has been changed.

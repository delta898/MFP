# OpenAI Codex Account Generation

- Branch: `codex/openai-codex-generation`
- Start date: 2026-12-17
- Base branch: `dev`
- Status: Implemented and committed; focused automated tests and user UI acceptance remain pending

## User need and goal

The user wants BlogGenius to generate text and images through the user's ChatGPT account with the OpenAI Codex CLI, discovered and launched from the user's environment.

## Scope

- Add `OpenAI (Codex)` as a selectable provider separately for text and image roles.
- Show model choices supported by the locally installed Codex CLI.
- Start Codex's supported ChatGPT login flow from Settings and report connection status; store credentials under a BlogGenius-specific `CODEX_HOME`.
- Invoke the user's installed Codex CLI for generation and keep existing API-key profiles available.
- Preserve the provider research as design context; implement OpenAI Codex only.

## Non-goals

- Reuse browser session cookies or undocumented consumer endpoints.
- Make external paid generation calls or change production configuration.
- Release, push, or merge.

## Initial architecture findings

AI generation is exposed through `src/services/ai/generation.js` and composed via AI generation composition. Provider transport currently lives in the `packages/plugins/core/ai-gateway/` Plugin. Project rules require credentials and provider transport to remain Host/Platform-owned and prohibit Application/Plugin operation inputs from carrying API keys.

## Design and decisions

- The user approved OpenAI Codex only, with separate text/image roles, a Codex-supported model list, and discovery/execution of Codex CLI from the user's environment.
- Authentication UX: `ChatGPT 계정 연결` starts the Codex-owned login flow in the system browser. Do not build a separate OpenAI OAuth flow or expose tokens in BlogGenius UI. Isolate Codex credentials in the app-specific `CODEX_HOME`.
- Existing API-key provider profiles remain available. Do not silently switch billing routes.

## Progress and verification

- Created this feature branch from `dev` after confirming the working tree was clean; renamed it to match the approved implementation scope before material code changes.
- Official provider research completed; implementation is underway.
- OpenAI documents an official ChatGPT plan OAuth flow for eligible Responses API requests in open-source/local apps, but its current limitations explicitly exclude Image Generation; commercial distribution requires separate eligibility/partner review.
- Google Gemini consumer/CLI OAuth is not a supported token source for third-party apps; Google's FAQ explicitly warns against piggybacking that OAuth. Google Cloud ADC is a separate project-billed path.
- Anthropic Claude consumer subscription plans cannot use Claude Platform linked billing; Claude Platform OAuth is a beta organization billing path for eligible direct-billed Console organizations.
- Added the detailed provider comparison, current code boundary, proposed architecture, rollout sequence, and implementation decision point to `2026-12-17-ai-subscription-auth-research.md`.
- Research phase completed; implementation is now in progress based on the user's explicit direction.
- User pointed to an existing OpenAI integration in `~/Project/ShortsGenius/`; inspected its code and corrected the initial image-support conclusion.
- `ShortsGenius/src/adapters/codex/runner.mjs` invokes the authenticated Codex CLI (`codex exec`) and enables the `image_generation` capability with `--enable image_generation`; `apps/desktop/electron/puzzle-worker.mjs` uses it for cover and character image creation. This is a Codex agent-runtime integration, not the direct ChatGPT OAuth Responses API route.
- OpenAI's current help documentation confirms Codex is available by signing in with a ChatGPT account and that image generation counts toward shared ChatGPT/Codex plan usage where applicable. Direct OAuth Responses API documentation still excludes its image tool, so these are distinct supported paths.
- Updated the research design to propose a Host-owned, bounded Codex runtime adapter for text and image, preserving existing direct API credential routes. BlogGenius distribution eligibility remains unresolved; the ShortsGenius code demonstrates technical feasibility but is not evidence of OpenAI distribution approval.
- User asked to recheck the current Gemini CLI text/image capability and third-party use conditions. Reviewed Google's current Gemini CLI documentation index, headless CLI reference, Google sign-in guide, FAQ, and the separate Google `gemini-api-cli` repository.
- Gemini CLI officially supports interactive/headless text prompting with Google sign-in for use by the CLI itself. Its current documented built-in feature index does not list image generation (it lists image/file understanding capabilities, which are distinct).
- Google's Gemini CLI FAQ explicitly prohibits third-party software from harvesting/piggybacking the CLI OAuth to access Google's backend. Therefore BlogGenius cannot mirror the Codex CLI integration with Gemini consumer OAuth based on current docs.
- Google's distinct `gemini-api` CLI supports image generation output but is an API client configured with API credentials. Google Cloud ADC/Vertex is another supported Google-login-backed route, but it is Cloud project/IAM billing, not the Google AI consumer subscription allowance.
- Expanded the provider matrix and design document with these distinctions and cited the current upstream docs. No product code or external generation calls were made; `git diff --check` is the narrow documentation consistency check.

## Implementation progress

- The user approved environment discovery/execution of Codex CLI and confirmed that its model list should be discovered dynamically from the installed CLI rather than maintained separately.
- Added a Host-owned Codex runtime for CLI discovery, refreshed model-catalog enumeration, app-scoped login/status/logout, bounded isolated generation workspace, text output, and validated PNG output. It does not read global Codex credentials.
- Added `openai-codex` text/image routes to AI Gateway and connected the Gateway through a Host-provided execution port. Settings combines the local CLI model list with the remote provider catalog and persists the selected role model/config.
- Settings UI now shows Codex-specific account controls in place of Base URL/API Key fields for that provider, while text and image retain separate selectors and share connection state.
- Added a non-generating Gateway model verification path for Codex and updated configuration readiness so Codex selections do not incorrectly require API keys.
- Static validation completed: `git diff --check` and `node --check` for changed JavaScript files passed. Focused automated tests and browser smoke have not been run; no paid generation calls have been made.
- Manual UI acceptance remains: inspect text/image Codex provider and live model lists; connect and disconnect the ChatGPT account; verify model-only connection check; exercise text and image generation and confirm the existing API-key provider path remains selectable.
- Follow-up from user review: moved `OpenAI (Codex)` directly after `OpenAI` and removed the explanatory Codex CLI account sentence so only the account action remains.
- Follow-up UX decision: Codex's `연결 해제` account control and the generic `연결 확인` submit action were confusing because Codex's submit path saves the model and performs only a local account/model check. Codex now uses `모델 저장`, saves without calling the connection-test endpoint, and reports save success separately from whether a ChatGPT account is connected. The existing API-key provider submit flow remains `연결 확인` (save plus provider check).
- Follow-up UI adjustment: on Codex role cards, account connect/disconnect and model save now share one horizontal action row; narrow viewports may wrap the row.
- Changed model discovery from `codex debug models --bundled` to the CLI's default refreshed `codex debug models`, with bundled-catalog fallback when refresh is unavailable. Local account-free probe of the installed CLI (`0.174.0`) returned GPT-6.2 Sol/Astra and older entries; that is the CLI-supported catalog, not an account-entitlement check. The current OpenAI changelog lists CLI `0.178.0`, and its model guide lists GPT-6.3 Astra, so installing a newer CLI is needed to expose that newer model. Account-specific access still cannot be verified until the user connects; generation remains the final provider-side check.
- User approved a CLI version/setup status: detect missing Codex CLI, compare installed version with the npm `latest` tag for `@openai/codex`, and show installed/latest versions plus install/update guidance. The app does not install or upgrade the user's CLI; command copying is an explicit user action. The latest lookup is read-only and cached for six hours, and unavailable network metadata reports an unknown state rather than an assumed update.
- Implemented four Settings states (`not_installed`, `up_to_date`, `update_available`, `check_unavailable`). The UI shows the available latest version even when the CLI is missing, links to the official install/update guide, and offers a copyable command selected from the detected npm/Homebrew/other executable path. Codex CLI remains user-managed.
- After this addition, `git diff --check` and `node --check` for the changed runtime, Settings Application, and Settings UI JavaScript passed. No automated tests, CLI installs/upgrades, or generation calls were performed.
- Codex model selection now saves without running a connection test; account connection is reported independently. Account and save actions share a horizontal row in Codex role cards, with wrapping on narrow layouts. Final static checks (`node --check` for the settings UI script and `git diff --check`) passed. Browser visual acceptance and focused automated tests remain pending.

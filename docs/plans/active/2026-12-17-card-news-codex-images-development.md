# Card News Codex Image Provider

- Branch: `codex/card-news-codex-images`
- Start date: 2026-12-17
- Base/parent branch: `codex/openai-codex-generation`
- Status: Implementation complete; automated tests and user acceptance remain pending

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

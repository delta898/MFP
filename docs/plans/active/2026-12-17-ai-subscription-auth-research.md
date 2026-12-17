# AI subscription authentication research and design

**Date:** 2026-12-17
**Status:** Research complete; implementation direction needs product decision
**Branch:** `codex/openai-codex-generation` (based on `dev`)

## User goal

Reduce the setup and separate API billing burden for AI writing and image creation by letting a user authorize BlogGenius through an existing provider account or subscription.

## Findings

| Provider/account | Official external-app path | Billing and eligibility | BlogGenius text | BlogGenius image |
| --- | --- | --- | --- | --- |
| OpenAI ChatGPT plan | Sign in with ChatGPT OAuth, PKCE, with explicit `chatgpt.tokens.use.direct` consent. The documented plan-usage flow is open to open-source apps and local apps; paid/hosted commercial apps need partner approval/selection. A separate route is invoking the official Codex CLI / Codex client while signed in with the user's ChatGPT account. | Eligible ChatGPT plan allowance/credits with per-app controls and provider usage limits; not an API key. Codex activity and image generation count toward plan usage where the plan has shared usage. | Responses API OAuth supports text with strict requirements. **Codex CLI agent execution can generate text** using its supported Codex models and local harness. | Responses API token-sharing expressly excludes its `image_generation` tool. **Codex CLI agent execution can generate images** when launched with `--enable image_generation`; this is the route used by ShortsGenius. |
| Google AI / Gemini consumer subscription | Gemini CLI can sign in to Google for use inside Gemini CLI. Google's Gemini CLI FAQ explicitly says harvesting/piggybacking that OAuth from third-party software to access its backend violates terms and may lead to account suspension. | Gemini CLI user OAuth is supported for the CLI itself, subject to its account/project/quota rules; it is not a transferable credential for BlogGenius. Gemini API and Google's separate `gemini-api` CLI use API credentials. Vertex AI can use ADC/IAM tied to a Cloud project. These are distinct from consumer subscription quota. | Gemini CLI supports text interaction for its own CLI session; no documented permission for BlogGenius to piggyback that session/OAuth. Google Cloud Vertex is a separate project-authorized route. | **Not a native Gemini CLI capability documented in its feature list.** Google's separate `gemini-api` CLI has image-generation commands but requires API authentication. Vertex image models are a separate Cloud project/billing route. Therefore Gemini consumer OAuth does not give BlogGenius a supported image-generation path.
| Anthropic Claude consumer plan | Pro/Max/Ultra/Team/Enterprise subscription cannot be linked to third-party apps for Claude Platform usage. Reusing Claude Code subscription credentials is not the supported route for a general content app. | Claude Platform OAuth linked billing is in beta and bills an eligible customer's Claude Console organization directly. Requires app registration/review, eligible direct-billed org, and Admin/Billing role; consumer subscription plans cannot be linked. | Technically a possible organization-billed Claude Platform connection after eligibility/review. | Claude is not an image-generation provider; image output still requires a separate image provider.
| Other providers | Provider OAuth / workload identity varies; an OAuth login is not itself permission to consume a subscription's model allowance. | Evaluate provider-specific official delegated inference or linked billing rather than reuse of CLI/browser tokens. | Case-by-case. | Case-by-case; many text providers do not generate images.

### OpenAI restrictions and distinct execution routes

- ChatGPT identity sign-in and permission to use a ChatGPT plan are separate grants. Identity alone does not authorize model calls.
- Eligible OAuth inference uses `/v1/responses`, access-token bearer auth, model availability scoped to the account, `store:false`, and streaming. The documented endpoint explicitly forbids ChatGPT `backend-api` use.
- The currently documented direct token-sharing Responses API route does not support Image Generation, Files API, File Search, Code Interpreter, native computer use, hosted MCP/connectors, or several standard Responses request fields. This does **not** mean ChatGPT-plan-backed image generation is unavailable through Codex: Codex is a separate first-party agent harness with an image-generation capability.
- Codex CLI accepts `--enable image_generation`; the ShortsGenius implementation calls the installed `codex exec` command with that flag for cover and character generation. The user confirms this flow generates images. OpenAI says Codex tasks and image generation consume ChatGPT plan usage/credits subject to the applicable plan limits.
- OpenAI docs describe token-sharing access for open-source/local apps; paid or hosted commercial applications are directed to an interest/partner process. BlogGenius is proprietary/commercially licensed, so its eligibility for a distributed product is not established by the public OSS route.

## Gemini CLI: current text, image, and OAuth boundary

- Google's official Gemini CLI quickstart documents interactive and headless text prompts (`gemini -p ...`) and Google account login for using the CLI. This means the CLI itself can use the account's Gemini CLI entitlement/quotas.
- Google's Gemini CLI FAQ explicitly says third-party software must not harvest or piggyback on Gemini CLI OAuth to access Google's backend; it calls this a direct policy violation that may lead to account suspension. BlogGenius must not read Gemini CLI's cached credentials or launch hidden requests against Gemini CLI's private backend using them.
- The Gemini CLI documentation feature index covers text-oriented model conversations, tools, extensions, file management, and image understanding, but it does not document built-in image generation as an agent tool. Image understanding is not image generation.
- Google's distinct `gemini-api` CLI documents `gemini-api image ...` and writes generated image files, but it is an API client: its documentation instructs the user to configure a Gemini API key. That can be called from an agent shell but does not turn Gemini CLI's Google-account subscription login into a delegated image API.
- Google Cloud's Gemini platform separately supports project authentication using Application Default Credentials (ADC); supported model and modality availability, location, quota, and billing are determined by that Cloud project. This could be an authorized Google-login setup path for a user-controlled Cloud project, but it is not use of a Google AI consumer plan.
- **Conclusion:** unlike the observed Codex CLI route, current Gemini CLI evidence does not support reusing its Google sign-in for a third-party app's text or image generation. A policy-safe Gemini option remains API key or explicit Google Cloud project/ADC authentication, with text and image routes enabled only for models the project supports.

## Current code boundary

- Product generation consumes the shared `src/services/ai/generation.js` contract.
- `src/composition/ai-generation.js` adapts that service to the `ai-gateway` Plugin.
- `packages/plugins/core/ai-gateway/` owns supported provider protocols and transport.
- The Host resolves stored provider credentials through an opaque `profileRef`; secrets do not travel in Plugin operation inputs.
- Text and image are distinct operation kinds already, which supports adding an auth mode per provider and capability without leaking auth concepts into Blog or other Applications.

## Proposed design

1. Keep AI Generation's product-neutral `text` and `image` service contract. Applications continue to request a generation capability, not an account login or subscription provider.
2. Separate transport modes instead of assuming one bearer token works for both: (a) direct OAuth Responses API for supported text, and (b) a Host-owned Codex execution adapter for Codex's text/image agent capabilities using the user's installed, authenticated Codex client. Do not add an analogous Gemini CLI OAuth adapter unless Google publishes an allowed third-party authorization contract.
3. For the Codex route, invoke a bounded Codex CLI/app-server workflow in an isolated BlogGenius workspace and constrain outputs to declared files. Resolve model and tool support from Codex's supported catalog/capabilities; do not read or copy private Codex auth files, browser cookies, or tokens into AI Gateway operations.
4. Keep normal API-key provider profiles as a separate explicit billing route. Do not silently fall back between subscription usage and API billing.
5. Make the UI distinguish ChatGPT/Codex account authorization from API credentials and show the selected model, generation capabilities, usage source, and limits. A denied, expired, or rate-limited session must preserve prior generated content and offer explicit reconnection or another billing route.
6. Before shipping this integration to BlogGenius users, verify whether its proprietary local desktop distribution qualifies for the documented Codex/ChatGPT consumer integration, or whether OpenAI partner approval is required. Use the published Codex CLI/app-server contract, not private session files or undocumented endpoints.

This stays within the existing service / Plugin adapter / Composition / Host credential boundary and avoids making an AI vendor's login an Application concern.

## Recommended implementation sequence

1. **Eligibility and runtime spike:** confirm local desktop distribution eligibility and inspect Codex CLI/app-server's supported public capabilities/version contracts. ShortsGenius proves a local CLI integration exists, but not by itself that BlogGenius's distribution is authorized.
2. **Narrow text+image proof:** behind explicit user selection, route one Blog Beta text operation and one image operation through Host-owned Codex execution in a temporary isolated workspace. Do not make paid generation calls without explicit approval.
3. **Product integration:** connect the existing AI Generation service and Blog Beta controls to select the Codex account route while preserving API-key provider profiles and prior outputs on errors.
4. **Account lifecycle and UX:** use Codex-supported sign-in/reconnect/usage errors. Do not recreate OAuth/token storage if Codex app-server can own this lifecycle.
5. **Other providers:** add only after verifying an official delegated-inference/billing contract and model-kind capabilities. For Google, investigate supported Vertex ADC/IAM as a project-billed auth mode; keep Gemini CLI OAuth out of scope absent a policy change.

## Approved implementation scope

The user approved implementing OpenAI Codex first, for text and image as separate roles, with the model list discovered from the locally installed Codex CLI. The CLI is found and run from the user's environment rather than bundled. Settings starts the Codex-owned ChatGPT login flow and shows account status; the app uses a BlogGenius-specific `CODEX_HOME` so this connection remains separate from the user's global Codex setup. The selected model ID is persisted with the existing role settings, while the supported model inventory is queried from the CLI at runtime and is not duplicated in the app catalog. Existing API-key providers remain available. This is an implementation decision, not a legal/distribution eligibility conclusion; review distribution eligibility before shipping to other users.

## Sources

- OpenAI, [ChatGPT plan usage overview for open-source apps](https://developers.openai.com/siwc/token-sharing-open-source/)
- OpenAI, [Sign in with ChatGPT quickstart and eligibility](https://developers.openai.com/siwc/quickstart)
- OpenAI, [Responses API models and inference](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference)
- OpenAI, [Preview limitations, including unsupported Image Generation](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations)
- OpenAI, [Codex with your ChatGPT plan](https://help.openai.com/en/articles/11369540-using-codex-with-your-chatgpt-plan)
- OpenAI, [ChatGPT and Codex shared usage, including image generation](https://help.openai.com/en/articles/20001625-understanding-chatgpt-and-codex-shared-usage-limits)
- OpenAI, [Codex CLI documentation](https://developers.openai.com/codex/cli)
- OpenAI, [Image Generation API and Responses tool](https://developers.openai.com/api/docs/guides/tools-image-generation)
- OpenAI Help, [Using your ChatGPT plan in other apps and sites](https://help.openai.com/en/articles/20001542-using-your-chatgpt-plan-in-other-apps-and-sites)
- Google, [Gemini API authentication](https://ai.google.dev/gemini-api/docs/get-started)
- Google Gemini CLI, [FAQ on third-party use of its OAuth authentication](https://github.com/google-gemini/gemini-cli/blob/main/docs/resources/faq.md)
- Google Gemini CLI, [Current feature index](https://github.com/google-gemini/gemini-cli/blob/main/docs/index.md)
- Google Gemini CLI, [Headless CLI and command reference](https://github.com/google-gemini/gemini-cli/blob/main/docs/cli/cli-reference.md)
- Google Gemini CLI, [Sign in with Google and CLI authentication setup](https://github.com/google-gemini/gemini-cli/blob/main/docs/get-started/authentication.mdx)
- Google, [Official Gemini API CLI, which requires API authentication](https://github.com/google-gemini/gemini-api-cli)
- Google Cloud, [Gemini platform authentication](https://docs.cloud.google.com/gemini-enterprise-agent-platform/machine-learning/authentication)
- Anthropic, [Claude Platform OAuth overview](https://platform.claude.com/docs/en/manage-claude/oauth-apps/overview)
- Anthropic Help, [Third-party linked billing eligibility](https://support.claude.com/en/articles/18467148-use-your-claude-platform-account-in-a-third-party-app)

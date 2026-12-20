# AI Model Management

## Ownership

AI model support separates trusted executable behavior from centrally managed
model metadata. Supabase is the sole source of catalogued provider/model
availability and metadata; BlogGenius and the AI Gateway do not maintain separate
model allowlists.

- `packages/plugins/core/ai-gateway/` owns the catalog operation, catalog
  refresh/cache lifecycle, and provider-neutral generation operations. Its
  `describeSupport()` declaration defines implemented `kind + provider +
  transport` routes, not model IDs.
- `packages/plugins/core/ai-gateway/provider-transport.js` owns provider
  authentication, endpoint resolution, and network transport. The Host supplies
  a narrow credential/profile resolver; it does not implement the provider
  transport.
- Supabase `ai_model_catalog_versions` is the only source of catalogued model and
  provider availability/metadata. The Gateway filters catalog entries to routes
  implemented by its support declaration before exposing them.
- `packages/plugins/core/ai-gateway/transport-registry.js` owns trusted
  `kind + provider + transport` mappings and endpoint/verification metadata.
  Provider transport and model selection consume this Plugin-owned contract.
- The AI Gateway Plugin's provider adapters translate catalog capability
  metadata into provider-specific request parameters at the transport boundary.
- `packages/plugins/core/ai-gateway/catalog-registry.js` validates catalog
  snapshots against Gateway support and maintains the synchronous runtime
  registry. It does not merge in a bundled selectable-model list.
- `src/adapters/storage/ai-model-catalog/supabase-port.js` provides the
  Host-owned Supabase RPC and local cache I/O ports injected into the Gateway.
- `src/services/ai/model-configuration.js` normalizes application configuration
  and resolves selections against the Gateway catalog and transport contracts.
- `packages/plugins/core/ai-gateway/provider-endpoints.js` contains the fixed
  provider API base URLs used by the Gateway transport. These URLs are not a
  model-availability fallback or source for current model choices.

User configuration must not contain a copy of the product catalog.

## Model Contract

Each supported model is described using:

- `key`: stable `{provider}:{model_id}` reference
- `kind`: `text` or `image`
- `provider`: product/provider namespace
- `transport`: trusted local adapter ID
- `code` / remote `model_id`: provider API model identifier
- `name` / remote `display_name`: user-facing label
- `status`: lifecycle policy
- `capabilities`: request-policy inputs
- `minimum_app_version`: optional compatibility floor

Provider presentation is described separately for each model kind:

- `kind`: `text` or `image`
- `id`: provider identifier
- `display_name`: UI label
- `sort_order`: explicit provider position

Provider IDs represent the API vendor, not a product or model family. The canonical
IDs are `openai`, `anthropic`, `google`, `kie`, and `direct`. Product families such
as GPT, Claude, Gemini, and Nano Banana remain model names under those vendors.
Google Gemini and Nano Banana models use the `gemini_generate_content` transport.
The bundled Google Gemini image list contains Nano Banana 2.1
(`gemini-nano-banana-2.1`), Nano Banana 2 (`gemini-3.1-flash-image`), and
Nano Banana 2 Lite (`gemini-3.1-flash-lite-image`). Gemini image requests
currently use the provider's default 1K output size.
The retired Imagen API is not a supported product transport.

Legacy local selections using `gemini` are normalized to `google` when read. New
catalog keys and saved selections use `google` only.

Provider and model ordering are independent. The app does not infer semantic
versions, model families, or performance tiers from model names. Catalog entries
must set each model's `sort_order` explicitly using the provider-specific rules
below:

- provider `sort_order` follows user-facing provider-name ascending order
- model `sort_order` is assigned explicitly in the catalog; do not apply one
  universal version-versus-tier sort to every provider
- Claude: sort by model tier first, in this order: Fable, Opus, Sonnet, Haiku.
  Within each tier, put the higher version first (for example, Fable 5.2 before
  Fable 5.1).
- Gemini text: sort by version descending first, then by capability within that
  version. For Gemini 4, Carbon precedes Argon; then continue with Gemini 3.8,
  3.6, 3.5, and 3.1 Pro.
- OpenAI text: sort by version descending first, then use the agreed tier order
  within each version: Sol, Terra, Astra where present, then Luna. A higher
  version always precedes every lower version (for example, all 6.1 models come
  before 6.x, which come before 5.6).
- OpenAI image: sort by version descending first; within a version, Sunburst
  precedes Flare. Unqualified/base models follow the tiered variants.
- Preserve these provider-specific rules when adding models, including when a
  newer version or a tier not currently present is introduced.
- `direct` remains a UI-owned final option

The current trusted transports are:

- `gemini_generate_content`
- `openai_chat_completions`
- `anthropic_openai_compat`
- `kie_openai_chat`
- `kie_claude_messages`
- `kie_responses`
- `kie_market_image_jobs`
- `openai_images`

Adding a model that uses one of these transports can be done through the remote
catalog. Adding a new protocol, endpoint shape, authentication method, or response
parser requires an app release.

## Trust Boundary

Remote catalog data may select a locally allowlisted transport and set validated
model metadata/capabilities. It cannot set arbitrary base URLs, authentication
headers, executable code, response parsers, or API-key destinations.

The registry rejects:

- unknown schema versions
- unsupported `kind + provider + transport` routes
- malformed lifecycle states
- entries requiring a newer app
- stable keys that do not match their provider/model ID
- unsupported capability keys
- malformed or unsupported provider ordering entries

Direct-input models remain an explicit user-controlled OpenAI-compatible exception.
Their Base URL is entered and confirmed by the user rather than supplied remotely.

## Catalog Loading

Catalog channel selection follows the resolved runtime environment, not the
application updater setting: `development` and `local` runtimes request the
`development` catalog; `production` requests `production`. The independent
`system.update_channel` setting controls app update eligibility only. Supabase
project selection remains environment-profile-owned.

The AI Gateway owns refresh coordination, TTL, in-flight request coalescing, and
last-known-good behavior. In BlogGenius, Composition injects the Host-owned
Supabase RPC and local-cache ports and uses the Plugin catalog registry for
snapshot validation/application and synchronous reads:

1. The Gateway hydrates the last-known-good disk snapshot when its catalog is
   first read.
2. `models.list` refreshes from the Supabase `get_ai_model_catalog` RPC when the
   refresh TTL has elapsed, or when a caller explicitly requests a refresh.
3. The Host validates the complete snapshot and applies it to its synchronous
   registry. The Gateway exposes that snapshot after filtering it to routes
   implemented by the Gateway.
4. A valid fetched snapshot is cached. If refresh fails, the Gateway retains the
   previously applied cached snapshot; if no valid snapshot exists, the catalog
   is unavailable rather than silently falling back to a bundled model list.

Settings obtains selectable model choices through the AI Gateway. Runtime
selection resolution reads the same Host registry snapshot; the Application does
not maintain a second inventory and does not compute an intersection between an
independent app catalog and Gateway model IDs. Supabase remains the unique source
for catalogued model availability, while Gateway support declarations remain the
trusted protocol-capability boundary.

## Lifecycle

- `active`: selectable
- `preview`: selectable with preview semantics
- `deprecated`: selectable during a migration window
- `hidden`: removed from new selection but retained for existing resolution
- `unavailable`: retained for diagnosis and blocked at runtime

An announced shutdown does not require immediate removal from new selections. A
model may remain selectable during a useful migration window when it is still
operational and provides distinct value. Existing selections remain readable after
the model is hidden.

## Generation-free Connection Checking

The AI settings screen can check the currently entered selection before it is
saved without generating text or images. The settings API resolves the same
catalog selection used by normal runtime configuration and delegates to the
AI Gateway Plugin's `models.verify` operation through
`src/adapters/plugins/ai-gateway.js`. Unsaved credentials are held in a
short-lived in-memory Host profile and referenced by an opaque UUID for this
operation; they are never placed in the operation payload.

- OpenAI models use the model metadata endpoint.
- Google Gemini and Nano Banana models use the Gemini model metadata endpoint and
  inspect advertised generation methods when available.
- Anthropic models use the native Claude model metadata endpoint.
- Direct OpenAI-compatible servers use `/models` and must expose the selected ID.
- KIE.ai uses its account credit endpoint because it does not expose a free
  per-model metadata endpoint. The result confirms provider account connectivity
  and returns the remaining credit; it does not claim selected-model verification.
- The Plugin dispatches by the trusted catalog provider/transport boundary, not
  by arbitrary remote URLs.
- API keys are used only in the outbound request and are never included in the
  check result.
- Successful results expose the resolved model, transport, elapsed time,
  `check_type: metadata`, and `generation_performed: false`.

This check verifies authentication, connectivity, and model discovery. It does
not prove generation quota, billing balance, request-option compatibility, or
successful content generation.

For KIE.ai, the narrower provider-account check verifies authentication,
connectivity, and the credit response only. Model route compatibility requires an
explicitly approved minimal generation call.

## KIE.ai Boundary

KIE.ai is presented as one provider in both text and image model settings. Its
upstream model families remain models under that provider rather than becoming new
provider names.

KIE protocols are split by trusted local transport. The initial
`kie_openai_chat` adapter supports route-selected Gemini OpenAI-compatible models
at the fixed `https://api.kie.ai` host. A validated catalog model ID supplies only
one path segment; it cannot supply a host, arbitrary URL, authentication header, or
parser. Responses are parsed as OpenAI chat responses with a narrowly scoped
Gemini-shaped fallback for the inconsistency in KIE's published examples.

KIE Claude models use the separate `kie_claude_messages` transport. It owns the
fixed `POST https://api.kie.ai/claude/v1/messages` endpoint and Anthropic Messages
request/response mapping while reusing the Host-resolved KIE credential and
provider transport allowlist. System messages are mapped to the Messages `system`
field; user/assistant turns remain in `messages`. Requests are non-streaming and
require `max_tokens`, defaulting to 4096 when the caller does not provide a limit.
KIE Claude is deliberately distinct from direct Anthropic's OpenAI-compatible
route. The model's catalog transport is part of route selection so different KIE
text protocols do not fall through to another KIE adapter.

KIE GPT 5.6 Sol, Terra, and Luna use the separate `kie_responses` transport.
The adapter owns the fixed `POST https://api.kie.ai/codex/v1/responses` endpoint,
Bearer authentication, non-streaming Responses request shape, and extraction of
`output_text` blocks. The initial BlogGenius contract is text-only, uses low
reasoning effort, and does not enable tools, web search, or structured output.
All three routes were verified through the real BlogGenius adapter with minimal
requests: Luna and Terra consumed 0.01 credit each, while Sol consumed 0.02.

KIE Market image models use the separate `kie_market_image_jobs` transport. It
submits one paid task, polls only the returned task ID for up to 15 minutes, and
downloads a successful result immediately. Submission is never automatically
repeated because a timeout can occur after KIE accepted the paid task. Query and
download retries cannot create another generation. A minimal atomic local journal
keeps task identity and state without prompts or secrets.

Polling itself is intentionally quieter than the generic synchronous-request
heartbeat. User-visible logs record submission once, summarize a pending task no
more than once per 60 seconds, report meaningful 25% progress milestones when KIE
provides them, and then record the terminal result. Poll-query retry warnings remain
unthrottled because at most five consecutive retries are allowed and each is useful
for diagnosis.

KIE image request handling is owned by the trusted Gateway adapter. Model-specific
request fields are explicit there; models using the shared prompt/aspect-ratio
shape can use that generic path. KIE Kling Image 4.0 maps the app's resolution
choice to KIE's lowercase `resolution` values. MiniMax H3 Image and GPT Image 2.6
Economy use their documented resolution fields. A remote catalog entry is
selectable only when its local transport and request contract can build a valid
request.

The initial three KIE Gemini routes were verified against the real API with
non-streaming, text-only, minimal-token requests. All returned OpenAI chat response
objects and reported 0.01 credit for the validation request. Structured output and
image input remain disabled in the catalog because they were outside that verified
contract.

The released catalog path was also verified end to end: catalog `2026-07-31.4`
loaded from cache after app restart, and the shared AI Generation service
successfully dispatched the selected KIE Gemini 3.6 model through
`kie_openai_chat`.

## Configuration Boundary

`ai_settings.TEXT_MODEL` and `ai_settings.IMAGE_MODEL` store the user's selection.

Known presets persist only:

- `provider`
- `code`
- `api_key`

Direct OpenAI-compatible models additionally persist:

- `name`
- `base_url`

Catalog display names, transport IDs, provider endpoints, and capabilities are
resolved at runtime and are not duplicated into user configuration.

`ai_settings.CHAT_MODEL` selects whether common Chat work reuses the writing model
or uses an independent Text Model catalog selection.

`ai_settings.MODEL_PROFILES` is UI connection history. It stores one normalized
profile per role (`text`, `image`, `chat`) and provider. Roles never share API keys
implicitly. Catalog profiles retain the API key and last model code, while a
`direct` profile also retains its model name and Base URL. The currently active
selection is duplicated into its profile during settings save, but runtime model
resolution continues to use `TEXT_MODEL`, `IMAGE_MODEL`, and `CHAT_MODEL` only.

Unsaved provider changes exist only in the settings page memory. They are not put
in browser storage, the remote Model Catalog, logs, or activity history.

## Supabase Operations

Apply the canonical migration chain; `supabase/migrations/202608270009_ai_model_catalog.sql` creates the version table and read-only
`get_ai_model_catalog(channel, app_version)` RPC.

The initial remote catalog is consumed from app `0.1.15` onward. Deployed `0.1.14`
builds do not load it. Each catalog row has a top-level `minimum_app_version`, and
the RPC returns the newest published snapshot compatible with the requesting app
version. Multiple published snapshots therefore coexist when a newer catalog
depends on app-side transports, request fields, or runtime policy unavailable in
older releases.

Prefer a snapshot-level compatibility boundary for such changes. For example, a
catalog gated at `0.5.2` can remain published alongside a legacy snapshot serving
`0.5.1` and earlier clients. Per-model minimum versions remain useful for isolated
model additions, but should not replace the snapshot boundary when the catalog as
a whole assumes new runtime behavior.

Catalog rows move through:

```text
draft -> published -> retired
```

Only service-role/SQL operations can modify rows. App clients can execute the RPC
but cannot read or mutate the backing table directly. Publishing a new gated
snapshot must not retire an older published snapshot while supported app versions
still route to it. Rollback retires only the faulty newer snapshot; the compatible
legacy snapshot remains published and becomes the automatic fallback.

## Migration

Legacy `ai_presets` values in existing user config are ignored.

The next major settings save removes `ai_presets` and writes compact model
selections. This avoids rewriting user config during startup while still converging
old installations onto the current structure.

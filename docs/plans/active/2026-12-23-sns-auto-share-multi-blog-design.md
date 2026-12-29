# SNS Auto Share Across Multiple Blogs

## Status

- Implemented on the current working branch; focused automated tests pass.
- Browser smoke is blocked because this environment cannot bind a local loopback listener (`EPERM`).

## User Need and Goal

The SNS auto-share settings currently select Naver or WordPress as provider-level RSS sources. With multiple connected blogs, users need to choose individual blogs. Selecting a newly added blog must not enqueue its existing RSS posts for automatic SNS publishing.

## Current Behavior

- `SNS_SOURCE_BLOGS` stores provider names (`naver`, `wordpress`) in local structured config.
- RSS discovery resolves feeds from configured providers, fetches all resolved feeds, and marks new entries `대기` when their provider is selected or `건너뜀` otherwise.
- The `SNS` Google Sheet is the durable delivery queue and status ledger (`대기`, `처리 중`, `완료`, `실패`, `건너뜀`). One source entry has the same `entry_key` on one row per SNS destination channel. `채널 이름` is the SNS destination account, not the originating blog. Each row also retains `원문 플랫폼` and `원문 URL`.
- `건너뜀` is a terminal delivery outcome, so it should not silently double as an initial-feed baseline state.
- Entry deduplication currently hashes RSS GUID, falling back to normalized article URL, without blog identity. Keep the current Sheet columns and enrich the existing `원문 플랫폼` cell with a readable source identity such as `naver · amadejjs` or `WordPress · blog.gongzza.com`. Keep stable connection IDs in the internal entry model and entry-key calculation; do not use display text as the stable identity.

## Proposed User Behavior

1. Settings lists individual active connected blogs using their concise identities (Naver blog ID or WordPress host). Buffer workspace and channel selection remain independent and unchanged.
2. Existing provider-level selections migrate to the provider's default connection only. Additional connected blogs require explicit selection.
3. Discovery fetches selected active connections only. Deselected feeds do not create skipped Sheet rows.
4. The first successful discovery for a newly selected connection establishes a baseline from the RSS items currently visible. Those items are not queued for SNS publishing.
5. Later discoveries queue only unseen items from initialized connections. Baseline state remains when a connection is deselected and selected again. Inactive connections are not fetched; their baseline is retained.
6. Existing Sheet delivery rows are not changed when source selections change. Pending deliveries remain pending unless the user changes their state through existing controls.

## Baseline and Persistence Proposal

- Store initialized connection IDs and first-snapshot RSS identities in local structured config under the SNS automation settings, rather than adding a new Sheet delivery status.
- Write baseline state only after the feed fetch for that connection succeeds. If baseline persistence fails, do not treat that connection as initialized; retrying the baseline must remain safe.
- An empty but successfully fetched feed still completes initialization, so a later first post is eligible for sharing.
- RSS only exposes a bounded snapshot. The baseline can cover only items visible during first successful discovery; it cannot claim to mark every historical post in the blog.
- Preserve old provider-level deduplication for existing default-connection deliveries, while making per-connection identities distinct. The existing `entry_key` remains shared across the SNS destination rows for one source post. Persist the source account label in the existing `원문 플랫폼` cell; old rows containing only `naver` or `wordpress` remain valid. Legacy matching must use existing keys and original URLs before adding a delivery.

## Affected Boundaries

- Settings Beta SNS distribution Application and UI: per-connection selection and migration from provider-level settings.
- SNS RSS discovery: selected active connection feeds, per-connection initialization and per-feed summaries.
- SNS Sheet store: connection-aware entry identity, readable source identity in the existing `원문 플랫폼` field, and compatibility with existing rows; no `건너뜀` rows for baseline content.
- Host configuration/composition: durable baseline persistence through an explicit settings/state port.
- Focused unit, settings contract, Sheet compatibility and browser smoke coverage.

## Non-Goals

- Changing Buffer workspace/channel selection, channel limits, or SNS delivery behavior.
- Automatically publishing old posts when a connection is added.
- Rewriting or deleting existing Sheet rows as a side effect of source selection changes.
- Changing manual SNS publishing or Card News source selection.

## Acceptance Checks

- Adding a blog with existing RSS posts creates no pending SNS deliveries for its initial visible snapshot.
- A post first appearing after initialization creates one delivery per selected Buffer channel.
- Repeated discovery does not duplicate deliveries, including when two selected blogs expose equal GUIDs.
- A partially failing multi-feed run initializes successful feeds independently and can retry failed feeds without losing the last valid baseline.
- Existing provider-only settings resolve to the default connection and existing pending/delivered Sheet rows remain deduplicated.
- Deselecting/reselecting and deactivating/reactivating a connection do not reset its baseline.
- SNS disabled, license denied, unavailable connections, and empty RSS feed retain safe no-publish behavior.

## Implementation Stages

1. Added connection-aware SNS settings and provider-level default migration.
2. Added per-connection RSS discovery, persisted first-snapshot baselines, and independent feed failure reporting.
3. Reused `원문 플랫폼` for provider plus blog identity; scoped entry keys by stable connection identity and retained legacy matching for default connections.
4. Updated Settings Beta to list individual connected blogs and preserve already queued deliveries when a source is deselected.
5. Focused tests pass. Browser UI smoke remains to run in an environment with loopback-listener permission; final visual acceptance remains with the user.

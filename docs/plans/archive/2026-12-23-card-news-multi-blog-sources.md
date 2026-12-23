# Card News Multi Blog Sources

- Branch: `codex/card-news-multi-blog-sources`
- Base/parent: `codex/multi-publishing-connections-plan-limits`
- Start date: 2026-12-23
- Status: Complete; reviewed and merged into `codex/multi-publishing-connections-main`

## User need and goal

Card News should let users choose feeds from multiple connected Naver and WordPress blogs, including up to five accounts per provider on Ultra, without making the feed-source manager crowded or confusing.

## Scope

- Extend the existing Card News feed-source manager to select individual connected blogs.
- Discover articles from selected active blog connections and retain source identity for filtering/display.
- Keep custom RSS management available and preserve existing Card News workflows.

## Non-goals

- Publishing generated Card News to Naver or WordPress (the current publish step targets SNS).
- Changing publishing connection credentials or plan limits.
- Broad redesign of Card News.

## Proposed design

Use the existing “피드 소스 관리” dialog as the single source-selection surface. Group active connected blogs by provider there; each item has one checkbox and a concise identity (Naver blog ID or WordPress label/site URL). Keep the custom RSS section. Persist selected connection IDs in Card News settings. In the feed list, show one tab per selected blog using its actual identity, and filter articles by that exact feed. For legacy installations, migrate the previous provider-level selection to the default active connection per provider when no explicit IDs exist.

## Decisions and tradeoffs

- The user's goal is multi-blog source selection for creating Card News, not multi-blog publication of the generated cards.
- User clarified that feed tabs themselves should represent individual connected blogs, not provider-level groups. The manager can remain grouped because selection there is configuration; the feed view needs quick switching by blog.

## Implementation and verification

- Updated the feed-source manager to show active Naver and WordPress connections as provider-grouped checkable rows; the custom RSS section remains below them.
- Persisted selected connection IDs with Card News source settings and made feed discovery read selected connections. Legacy setups default to their previous selected provider's default connection.
- Changed the feed tabs to one tab per selected blog, labeled with the Naver blog ID or WordPress host name (without provider prefixes or URL scheme), and filter each tab by feed ID. Feed rows also retain their source identity.
- Fixed source truncation to apply independently per feed ID instead of per provider; each blog now displays up to 50 posts. This resolved the second Naver blog showing zero because the first Naver feed had consumed the shared 30-item provider cap.
- During parent-merge verification, restored the legacy provider-level save contract for older settings clients while mapping it to the default connection when available. Explicit per-connection selection remains validated against the active connection catalog.
- Focused source tests passed (11/11).
- Parent-merge focused regression set passed (81/81), covering connection limits, settings routes and applications, Card News source selection, and per-feed article caps.
- Browser smoke reached and passed its Card News checks on two runs, but failed later in unrelated Blog Beta/widget flows (first an aborted focus-clock request, then a manuscript image action timeout). The complete browser smoke therefore remains unverified.
- JavaScript syntax checks and `git diff --check` passed.
- Manual visual acceptance remains for the user.

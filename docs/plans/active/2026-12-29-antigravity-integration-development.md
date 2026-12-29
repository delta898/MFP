# Antigravity integration

- Branch: `feature/antigravity-integration`
- Base: `release/v0.7.6`
- Started: 2026-12-29
- Status: implementation and offline verification complete; live generation pending approval

## Goal and scope

Verify a local Antigravity CLI integration for text and image tasks alongside the existing Codex runtime. Use the installed official CLI and its own authentication, with explicit user-owned credentials.

## Design

Keep process execution and CLI details in Host, wire through composition and the AI Gateway transport contract. Discover models and expose connection status where practical. Validate generated files and handle cancellation and timeouts. Use mocked subprocesses for automated checks.

## Decisions and limits

Google permits invoking the unmodified CLI in headless mode, including as a tool, and prohibits raw model proxies and shared entitlements. Keep the official runtime in control. No credential extraction, remote publishing, paid model calls, release, or version changes are in scope. Real generation requires separate approval.

## Progress and verification

- Local CLI 1.6.5 exposes print mode, JSON output, model selection and timeouts.
- Installed CLI status and model discovery were checked locally without generation. The account was connected and eight text models were listed.
- Added Host process execution, Gateway transport, settings and model selection integration. Image selection uses the built-in image-generator agent, with PNG validation and temporary workspace cleanup.
- Gateway and CLI runtime tests passed (30). Focused generation, configuration, card-news and settings contract tests passed (74). A local Chromium fixture verified the settings model selection, connection hint and hidden API key field.
- Real text and image generation were not performed. In particular, whether the image agent can save its artifact into the sandbox workspace remains unverified. A separately approved live check is needed.
- No merge, commit or release was performed.

## Account controls

Added Google account login and logout controls in AI model settings, backed by
the official CLI's login, status and logout commands. Account state is shared
with the local Antigravity CLI. Mocked CLI lifecycle tests and a Chromium
fixture verified the login/logout state transitions. Interactive Google login
was not performed during verification.

## Image cancellation follow-up

Antigravity image tasks can launch tool subprocesses. On POSIX, CLI tasks
now run in an isolated process group and cancellation or timeout terminates
the group, including subprocesses that ignore the initial termination signal.
Focused tests cover cancellation with a real local subprocess and operation
manager cancellation. Live Antigravity generation and interactive UI
verification remain untested for this follow-up. Windows still uses the
existing direct-process termination path.

## CLI model labels

Prefer discovered Antigravity model metadata over stored profiles for the
same provider and model ID. This prevents a stale display name from making
Card News logs appear to use a different image provider. A composition
regression test covers a stale FLUX label. No live generation was performed.

## Image capacity failures

The user-reported Card News request coincided with CLI image-generation
errors 503 (capacity) and 429 (quota exhausted). Capture the task log in the
temporary workspace and map recognized image errors to actionable Gateway
errors without exposing raw logs. The CLI log override and live generation
remain to be verified in the user's environment. Focused CLI and Gateway
tests passed with simulated logs.

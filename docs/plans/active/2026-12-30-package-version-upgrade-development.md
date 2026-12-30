# Package version upgrade

- Branch: `feature/package-version-upgrade`
- Base: `release/v0.7.6`
- Started: 2026-12-30
- Status: dependency assessment

## Goal and scope

Assess the outdated packages supplied by the user and propose a safe update sequence. Package changes require agreement on the selected scope. App version, release, publishing and unrelated cleanup are excluded.

## Approach

Compare installed, allowed and latest versions. Check runtime usage, upstream migration guidance and compatibility across coupled packages. Separate compatible updates from major-version migrations and internal dependencies. Verify approved changes with focused checks. Request approval before any broad suite.

## Decisions and progress

- Created a feature branch from the current release branch for assessment.
- No dependency versions have been changed.

## Assessment

Registry results matched the supplied outdated list. Current Node is 26.15.1,
with project minimum Node 24. Version targets below are candidates, not approved
changes.

### Stage 1: compatible updates

- Tiptap core, markdown, starter-kit and suggestion to 3.35.3 together.
  Their peer dependencies pin matching Tiptap versions. Rebuild the manuscript
  editor bundle and check editing, Markdown round trips and image slash commands.
  Update the existing version assertion in manuscript-image-slash-contract.test.js.
- Electron 44.13.3 and packager 20.3.1. Check desktop startup and packaging.
- Supabase 2.121.0, AJV 8.21.0, Cloudflare 7.5.0, moment-timezone 0.6.6,
  sharp 0.35.6. Check the corresponding adapter and native image tests.
- extract-zip 1.0.11 is an internal Electron package pinned exactly.
  Verify the desktop extract export and archive extraction.
- Playwright 1.66.1 needs matching browser binaries. Verify focused browser
  tests and account for browser download and cache changes.
- npm 12.2.3 is a separately pinned tool. Defer unless toolchain updates are
  explicitly included.

### Stage 2: major upgrades

- Electron 45.8.3 removes sandboxed preload Node shims and changes storage
  APIs. Audit preload and desktop startup before packaging.
- marked 18.4.5 is used for blog publishing and Markdown conversion. Test
  representative Markdown and HTML output. The advisory affecting 18.0.0 and
  18.0.1 was patched in 18.0.2.
- node-telegram-bot-api 2.5.1 has a redesigned API. Audit polling, message
  events, send methods, media and error handling against the migration guide.
- googleapis 191.0.0 and chalk 6.0.1 need a direct-use audit first. No direct
  imports were found in src, packages, scripts or testscripts. Consider
  removal separately if unused. Chalk 6 is ESM.

Sources

- https://github.com/electron/electron/blob/main/docs/breaking-changes.md
- https://github.com/ueberdosis/tiptap/releases
- https://github.com/markedjs/marked/security/advisories/GHSA-6v9c-7cg6-27q7
- https://github.com/yagop/node-telegram-bot-api/blob/master/CHANGELOG.md
- https://playwright.dev/docs/browsers

## Verification and remaining decisions

Read-only npm outdated and npm view checks completed. No package or lockfile
changes were made. Await user selection of update stages and exact scope.

## Stage 1 implementation and verification

The user approved the first group only. Updated the ten direct packages
listed in the proposal, keeping extract-zip, Playwright, npm and major
upgrades unchanged. Rebuilt the manuscript editor bundle.

The browser fixture initially lacked the shared AI button helper and a
secure origin. After correcting the fixture, the editor check exposed
initial content loading in undo history. Excluded imports from history and
updated the paste assertion to verify preservation of the original image
identifier when a pasted image collides with it.

Focused verification passed for 83 adapter, licensing, media, desktop and
application tests, eight editor contract tests, and the editor browser
smoke. Electron reported 44.13.3 and sharp produced a native PNG.
The full unit suite was not run. npm reported 29 vulnerabilities during
installation, matching the earlier SDK installation count. Security
remediation remains separate.

## Stage 2 scope

User approved extract-zip 1.0.11, Playwright 1.66.1 and npm 12.2.3
after the first-stage commit. Keep major upgrades and unused-package cleanup
out of scope. Verify archive extraction, browser launch and the existing
editor browser flow, and check the project-local npm version.

## Stage 2 verification

Updated the three approved packages and lockfile. A temporary ZIP was
extracted and its contents verified. Playwright's bundled Chromium launched
successfully, and the manuscript image slash browser smoke passed.
Project-local npm reported 12.2.3. The full unit suite was not run.

## Stage 3 implementation and verification

Updated marked to 18.4.5, Electron to 45.8.3 and Telegram Bot API to
2.5.1. Removed direct chalk and googleapis dependencies after checking
source imports. Transitive copies may remain.

Telegram v2 replaces the event-based client with SDK contexts and parameter
objects. The channel adapter translates these at one boundary and retains
IPv4 fallback through an explicitly declared undici dependency. SDK error
codes and retry information are included in existing diagnostics.

Passed 73 focused Telegram and Markdown/publishing tests, including an
offline SDK transport test. Electron 45 binary launched and loaded a
hidden window with an isolated temporary profile. Live Telegram calls,
packaging across platforms and final hands-on app validation remain
unverified. The full unit suite was not run. npm reported 29 audit
findings, unchanged in count from the previous installation.

The direct undici dependency was subsequently upgraded to 8.14.1 at the
user's request. All 29 Telegram tests passed, including a mocked IPv4
fallback using the new dispatcher. Electron 45's Node 24.24.0 loaded
undici and created a window in an isolated smoke test.

### Telegram pairing follow-up

Corrected a regression where a recoverable SDK polling error ended pairing
while the UI still requested a code. Saved connections now recheck their
existing destination, with explicit destination changes retaining pairing.
Verification is recorded against the credential/destination signature.
Offline SDK polling recovery and settings flow checks passed.

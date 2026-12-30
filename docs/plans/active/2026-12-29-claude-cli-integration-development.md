# Claude CLI integration

- Branch: `feature/claude-cli-integration`
- Base: `release/v0.7.6`
- Started: 2026-12-29
- Status: implementation and focused verification complete; live generation pending user approval

## Goal and scope

Connect the installed Claude Code CLI to BlogGenius AI text generation using the user's CLI login. Expose model selection and account status in settings. Image generation remains with existing image providers because Claude Code does not provide an image generation endpoint.

## Design and stages

Inspect the existing CLI provider contracts and official CLI options. Implement a Host-owned process runtime, wire it through the AI Gateway and model selection, expose account controls, then verify focused tests with mocked generation. Preserve cancellation and valid prior results. No paid generation, version changes, release or push are included.

## Decisions and progress

Use the existing kind, transport and provider configuration boundaries. Prefer the installed CLI's supported authentication and model aliases. Record verification and remaining live checks as work proceeds.


- Implemented the Host CLI runtime, text-only Gateway route, settings and
  selection integration for writing and chat. The local CLI is installed but
  was signed out during inspection.
- Settings starts Claude CLI login and polls account status, with logout
  available after connection. The CLI owns browser authentication.
- Model aliases are Sonnet, Opus and Haiku. The CLI resolves availability for
  the signed-in account at generation time.
- Focused runtime, Gateway, configuration, composition and settings tests
  passed (74), followed by two additional model-selection checks. A local Chromium fixture passed the account refresh and
  text selection UI flow. Chrome required an environment with process
  launch permission after the sandbox returned EPERM.
- No paid generation or interactive login was performed. Verify login,
  actual model access and generation with the user's account before merge.
  Full unit suite remains pending explicit approval at the integration gate.

## Provider selection presentation

Group provider selectors under API 연동 and CLI 연동 using native option groups.
Show Codex (OpenAI), Claude CLI (Anthropic), and Antigravity (Google) with
product names first. Provider identifiers and execution routing remain unchanged.
Apply the shared presentation to settings, Blog Beta, shopping and card news.

Focused settings browser smoke and Blog Beta, settings and card news UI contract
tests passed. Final visual review of native dropdown spacing remains with the user.

## Integration handoff

- Claude CLI model discovery now uses the official Agent SDK. Claude model
  choices prioritize the default, then newer versions, then Fable, Opus,
  Sonnet and Haiku for equal versions.
- Claude and Antigravity settings show CLI version status and update guidance.
  Antigravity's published version is read from the official changelog, which
  can lag the installed version.
- SNS has shared provider/model controls. Dashboard usage and connection
  loading are independent.
- Focused runtime, ordering and settings tests and isolated browser smoke
  checks passed. Live paid generation remains unverified.
- The user requested integration into release/v0.7.6 without running the full
  unit suite. Full-suite validation remains unverified.

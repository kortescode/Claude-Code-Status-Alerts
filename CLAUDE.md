# Status & Alerts for Claude Code

Shows what Claude Code is doing, outside the Claude Code panel: a status dot in the VS Code window title (visible from the Windows taskbar, macOS Dock menu, window switchers), the number of background agents still running, a status bar item, desktop notifications and optional spoken announcements. Author: Henri Hardillier. Licence: Apache 2.0.

## Architecture

```
Claude Code hooks (plugin/ or installed by the extension into ~/.claude/settings.json)
   |  each hook: POSIX sh, writes the event payload to a file, nothing else
   v
~/.claude/status-alerts/events/<unix-seconds>-<pid>-<kind>.json   ($CLAUDE_CONFIG_DIR respected)
~/.claude/status-alerts/windows/<pid>-<id>                         one per open VS Code window, holding the unix time it was last
                                                                   refreshed (every minute); hooks write nothing unless one is under 5 min old
   |
   v
VS Code extension (extension/)
   events.ts     watches the folder, claims files by rename (one window per event), routes by cwd -> workspace folder
   state.ts      pure state machine per session: idle | working | agents(N) | attention | error, plus background commands (tasks)
   extension.ts  combines sessions per window, sets the ${claudeCodeStatus} title variable, status bar, alerts
   alerts.ts     pure: which channel alerts for an announcement (filters), message templates in 12 languages
   notify.ts     desktop notifications (Windows toast via PowerShell + WinRT, osascript, notify-send)
   voice.ts      speech (Windows modern voices via WinRT, SAPI fallback; say; spd-say/espeak)
   installer.ts  adds/removes/updates our hooks in ~/.claude/settings.json (backup first, atomic write, only entries containing HOOK_MARKER)
   hooks.ts      single source of the hook definitions (also used to generate plugin/hooks/hooks.json)
```

Key facts this design relies on (verified in docs or VS Code source):

- VS Code 1.93+ command `registerWindowTitleVariable(name, contextKey)`: the title template uses `${name}`, the value is the context key, per window. We register `claudeCodeStatus` bound to context key `statusAlerts.title`.
- `package.json` `configurationDefaults` puts `${claudeCodeStatus}` at the start of the default `window.title` (visible even when the taskbar cuts long titles); `title.suffix` (a space) separates it from the rest. Users with their own title get a prompt to add it at the start.
- Claude Code `Stop` and `SubagentStop` inputs carry `background_tasks` (entries with `type` and `status`); we count types `subagent`, `teammate`, `workflow` whose status is not finished. `SubagentStop` fires for nested agents too; `SubagentStart` does not fire for background agents, so starts are counted from the `PostToolUse` of the `Agent` tool (`launch` kind, `tool_response.status` `async_launched`). Hooks fired inside a subagent carry `agent_id`: a main-thread `PostToolUse` while idle means the turn's events went missing (back to working); a subagent's means an uncounted agent.
- Title: ⚪ idle (extension active), 🔵 working, 🔵(N) agents + commands running (while working or after the turn), ⚪(N) only commands left, 🟠 attention, 🔴 error. Commands are counted from `background_tasks` at Stop, Interrupt and SubagentStop; between those events the count is not refreshed. Events are routed to the window that already follows the session, else the one whose folder matches the transcript's project directory (`transcriptInFolder`), else by `cwd`: Claude's shell can `cd` out of the workspace and `cwd` follows it. Alerts use the literal text of the workspace's own `window.title` as project name (`nameFromTitle`).
- `UserPromptSubmit` also fires when a background agent reports back, so the title goes back to "working" then idle by itself.
- Notification matcher values used: `permission_prompt`, `elicitation_dialog`, `elicitation_url_dialog`, `agent_needs_input`. StopFailure matchers map to ratelimit / auth / billing / error.
- Hooks are `async` (except SessionEnd), `shell: "bash"` (Git Bash on Windows). They use shell built-ins plus `date`, `head`, `cat`, `mkdir`, `mv` only: on Windows, `find` and `sort` may resolve to unrelated System32 programs.
- When a new version changes the hook commands, the extension replaces the installed ones at startup (`hookStatus().upToDate`). Payloads are capped (8 KB, 256 KB for Stop/SubagentStop/Interrupt); `parsePayload` reads `session_id` and `cwd` even from a cut payload.

## Decisions

- One public monorepo: extension, plugin and marketplace together, so the hooks are generated from one source.
- Published under Henri Hardillier's own name. Product name "Status & Alerts for Claude Code": descriptive on purpose (title dot, status bar, notifications, voice), ids: extension `kortescode.claude-code-status-alerts`, plugin `status-alerts`, GitHub repo `kortescode/Claude-Code-Status-Alerts`.
- Plugin and marketplace names must not start with `claude-` (reserved by the plugin directory validator). The "... for Claude Code" display name keeps it findable without implying it is an Anthropic product; READMEs say it is not affiliated.
- Marketplace name (in `.claude-plugin/marketplace.json`) = the GitHub user, so installs read `status-alerts@<github-user>`.
- Defaults: title dot, status bar and notifications on; voice off (opt-in). A first-run picker lets users choose.
- Keep-awake is out of scope (users can install the separate `claude-keep-awake` plugin).
- Nothing is ever written to users' projects.

## Commands

```
cd extension
npm install
npm test                      # compiles, then runs out/test/state.test.js (state machine, parsing, installer, hook shell command, alerts, toast XML)
npm run package               # .vsix
cd ..
node scripts/build-plugin.js  # regenerate plugin/hooks/hooks.json and sync versions; run after changing hooks.ts or the version
claude plugin validate ./plugin && claude plugin validate .
node scripts/set-identity.js --github <user> --publisher <id>   # replace GitHub user and VS Code publisher everywhere
```

Release: bump `version` in `extension/package.json`, add a `## X.Y.Z` CHANGELOG entry, run `npm test` and `node scripts/build-plugin.js`, commit, push to main. `.github/workflows/release.yml` then tests, packages, publishes to Open VSX, creates the `vX.Y.Z` tag and GitHub release with the `.vsix` and the CHANGELOG section, then publishes to the VS Code Marketplace. Both registries use trusted publishing (GitHub OIDC, `vsce publish --oidc` needs vsce 4+ and Node 22): no token is stored. Azure DevOps global PATs are being retired, so do not go back to a `VSCE_PAT` secret. It runs when `extension/package.json` changes on main, or by hand (Actions > Release > Run workflow); versions already published are skipped. Do not create the tag yourself: the release step only runs when the tag does not exist.

## Conventions

- TypeScript strict, no runtime dependencies. Keep pure logic in `state.ts` and `alerts.ts` and cover it in `src/test/state.test.ts`.
- User-facing text in English (British spelling). Built-in spoken/notification messages in the ten most spoken languages plus German and Japanese (`LANGUAGES` in alerts.ts: en, zh, hi, es, ar, fr, bn, pt, ru, id, de, ja); French uses "vous", German "Sie". No em dashes in docs.
- Never print or log hook payload content beyond the event kind and session id prefix.

## Not yet verified on a real machine

- Windows toast click focusing the right VS Code window (`vscode://file/<folder>`).
- WinRT voice path (Julie, Paul) versus the SAPI fallback.
- `Notification` hooks in the Claude Code VS Code extension (a bug report said they did not fire there in May 2026).
- `configurationDefaults` for `window.title` taking effect.
- macOS and Linux notifications and voice.
- Built-in messages other than English and French: not yet reviewed by native speakers.
- Voices in languages other than English and French (picking a voice by language on each OS).
- Remote windows (SSH, WSL, dev containers): the extension runs on the remote host there.

## Publishing checklist

- [ ] One week of real use on Windows; fix what comes up
- [x] `node scripts/set-identity.js --github kortescode --publisher kortescode`
- [x] Screenshots in `docs/images/` (banner, taskbar, notification, picker), linked from the READMEs with https URLs; logo in `docs/logo.svg`
- [x] GitHub repo public, tag v0.2.0, release with the .vsix; repo Website field set to the Marketplace page
- [x] VS Code Marketplace: publisher created, .vsix uploaded from the publisher portal
- [x] Open VSX (Cursor, VSCodium): `kortescode` namespace claim approved, extension public
- [x] Automatic releases: trusted publisher on Open VSX and Trusted Publishing policy on the VS Code Marketplace (`kortescode` / `Claude-Code-Status-Alerts` / `release.yml`, no environment); first run published 0.2.1 to Open VSX
- Claude Code plugin directory: not possible. Its validator (December 2026) accepts hooks, of any type, and scripts only from Verified organizations, and the plugin is only hooks. Users install the hooks from the extension, or from our own marketplace (`/plugin marketplace add kortescode/Claude-Code-Status-Alerts`).

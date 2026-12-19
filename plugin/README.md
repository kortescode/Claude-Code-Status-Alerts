# Status & Alerts (Claude Code plugin)

This plugin adds the Claude Code hooks used by the **Status & Alerts** VS Code extension, which shows what Claude Code is doing in the VS Code window title (working, waiting for you, error, number of background agents) and can show a desktop notification or speak a short announcement when Claude finishes or needs you.

The plugin only reports events. Each hook writes the event to a small file in `~/.claude/status-alerts/events`, which the extension reads and deletes. When no VS Code window with the extension is open, the hooks write nothing.

## Install

```
/plugin marketplace add your-github-user/status-alerts
/plugin install status-alerts@your-github-user
```

Then install the Status & Alerts extension from the VS Code Marketplace. If the extension already added the same hooks to your `~/.claude/settings.json`, run `Status & Alerts for Claude Code: Remove hooks` in VS Code so events are not reported twice.

## Requirements

- The Status & Alerts VS Code extension (VS Code 1.93 or later).
- Windows: Git for Windows, as the hooks run in Git Bash.

MIT licence. Independent project, not affiliated with Anthropic.

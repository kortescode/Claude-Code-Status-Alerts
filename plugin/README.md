# Status & Alerts for Claude Code (plugin)

This plugin adds the Claude Code hooks used by the **Status & Alerts for Claude Code** VS Code extension. The extension shows what Claude Code is doing in the VS Code window title (working, waiting for you, error, number of background agents), in the status bar, and through desktop notifications or spoken announcements when Claude finishes or needs you.

The plugin only reports events. Each hook writes the event to a small file in `~/.claude/status-alerts/events`, which the extension reads and deletes. When no VS Code window with the extension is open, the hooks write nothing. Nothing is sent over the network.

## Install

1. Install the [Status & Alerts for Claude Code](https://marketplace.visualstudio.com/items?itemName=your-publisher-id.status-alerts) extension in VS Code (or from [Open VSX](https://open-vsx.org/extension/your-publisher-id/status-alerts) for Cursor and VSCodium). When it offers to install the hooks, choose "I use the plugin".
2. In Claude Code:
   ```
   /plugin marketplace add your-github-user/status-alerts
   /plugin install status-alerts@your-github-user
   ```
3. Start a new Claude Code session.

If the extension already added the same hooks to your `~/.claude/settings.json`, run `Status & Alerts for Claude Code: Remove hooks` in VS Code so events are not reported twice.

## Requirements

- The Status & Alerts for Claude Code extension (VS Code 1.93 or later).
- Windows: Git for Windows, as the hooks run in Git Bash.

## Licence

MIT. Independent project by Henri Hardillier, not affiliated with or endorsed by Anthropic. Source and documentation: https://github.com/your-github-user/status-alerts

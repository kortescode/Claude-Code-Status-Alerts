# Status & Alerts for Claude Code (plugin)

This plugin adds the Claude Code hooks used by the **Status & Alerts for Claude Code** VS Code extension. The extension shows what Claude Code is doing in the VS Code window title (working, waiting for you, error, number of background agents), in the status bar, and through desktop notifications or spoken announcements when Claude finishes or needs you.

The dot in the title comes from the extension's `${claudeCodeStatus}` variable in VS Code's `window.title` setting. If you set your own title, in your user settings or in a project's `.vscode/settings.json`, it must contain that variable: see [The window title](https://github.com/kortescode/Claude-Code-Status-Alerts/blob/main/extension/README.md#the-window-title).

The plugin only reports events. Each hook writes the event to a small file in `~/.claude/status-alerts/events`, which the extension reads and deletes. When no VS Code window with the extension is open, the hooks write nothing. Nothing is sent over the network.

## Install

1. Install the [Status & Alerts for Claude Code](https://marketplace.visualstudio.com/items?itemName=kortescode.claude-code-status-alerts) extension in VS Code (or from [Open VSX](https://open-vsx.org/extension/kortescode/claude-code-status-alerts) for Cursor and VSCodium). When it offers to install the hooks, choose "I use the plugin".
2. In Claude Code:
   ```
   /plugin marketplace add kortescode/Claude-Code-Status-Alerts
   /plugin install status-alerts@kortescode
   ```
3. Start a new Claude Code session.

If the extension already added the same hooks to your `~/.claude/settings.json`, run `Status & Alerts for Claude Code: Remove hooks` in VS Code so events are not reported twice.

## Requirements

- The Status & Alerts for Claude Code extension (VS Code 1.93 or later).
- Windows: Git for Windows, as the hooks run in Git Bash.

## Licence

Apache License 2.0. Independent project by Henri Hardillier, not affiliated with or endorsed by Anthropic. Source and documentation: https://github.com/kortescode/Claude-Code-Status-Alerts

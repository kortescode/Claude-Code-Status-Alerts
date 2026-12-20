# Status & Alerts for Claude Code

See what Claude Code is doing without switching windows. A status dot in the VS Code window title shows whether Claude is working, waiting for you or stopped on an error, and how many background agents and commands are still running. Because it lives in the window title, you can read it from the Windows taskbar, the macOS Dock menu or any window switcher. Desktop notifications and optional spoken announcements tell you when Claude finishes or needs you.

![Status & Alerts for Claude Code: a status dot in each VS Code window title, desktop notifications and spoken alerts](https://raw.githubusercontent.com/kortescode/Claude-Code-Status-Alerts/main/docs/images/banner.png)

```
🔵 main.py - My Project - Visual Studio Code       Claude is working
🔵(2) main.py - My Project - Visual Studio Code    2 background agents or commands running (Claude working or done)
🟠 main.py - My Project - Visual Studio Code       Claude needs you (permission or question)
🔴 main.py - My Project - Visual Studio Code       The turn ended on an error (rate limit, authentication...)
⚪(1) main.py - My Project - Visual Studio Code    Claude is done, 1 background command still running (a dev server...)
⚪ main.py - My Project - Visual Studio Code       Claude is idle (the extension is active in this window)
```

## Features

- **Window title status**, per VS Code window, so each project shows its own state.
- **Background count** of the agents and commands still running once Claude is done. It goes down as agents finish, including agents started by other agents.
- **Status bar item** with the same information.
- **Desktop notifications** from your operating system. On Windows, clicking one brings back the VS Code window of that project.
- **Spoken announcements** (off by default), such as "My Project is done", with built-in messages in twelve languages.
- **Quiet when you are looking**: no notification or voice while the window is focused (unless you have been away from it for a while), plus optional quiet hours.
- **Local only**: no network access, no telemetry, nothing written to your projects.

![Desktop notification: My Project needs your permission](https://raw.githubusercontent.com/kortescode/Claude-Code-Status-Alerts/main/docs/images/notification.png)

![Choosing alerts: window title dot, status bar, desktop notification, voice](https://raw.githubusercontent.com/kortescode/Claude-Code-Status-Alerts/main/docs/images/picker.png)

## Install

1. Install the extension:
   - VS Code: [Status & Alerts for Claude Code](https://marketplace.visualstudio.com/items?itemName=kortescode.claude-code-status-alerts) on the Visual Studio Marketplace.
   - Cursor, VSCodium and other editors using Open VSX: [Open VSX](https://open-vsx.org/extension/kortescode/claude-code-status-alerts).
   - Or download the `.vsix` from the [latest release](https://github.com/kortescode/Claude-Code-Status-Alerts/releases/latest) and run `Extensions: Install from VSIX...`.
2. Accept the extension's offer to install the Claude Code hooks, or add them as a Claude Code plugin instead:
   ```
   /plugin marketplace add kortescode/Claude-Code-Status-Alerts
   /plugin install status-alerts@kortescode
   ```
3. Start a new Claude Code session in a folder open in VS Code.

The dot comes from a `${claudeCodeStatus}` variable in VS Code's `window.title` setting. If you never changed the title, the extension adds it for you. If you set your own title, in your user settings or in a project's `.vscode/settings.json` (which wins over the user settings), the extension offers to add the variable there; you can also write it yourself, with no space after it:

```json
{
  "window.title": "${claudeCodeStatus}My Project"
}
```

The text after the variable is also the project name used in alerts. See [The window title](extension/README.md#the-window-title) for details.

Requirements: VS Code 1.93 or later, Claude Code (in the terminal or the VS Code extension), and on Windows, Git for Windows (the hooks run in Git Bash). See the [extension README](extension/README.md) for settings, commands and troubleshooting.

## How it works

```
Claude Code hooks (plugin, or installed by the extension in ~/.claude/settings.json)
   |  each hook writes the event to a small file, nothing else
   v
~/.claude/status-alerts/events/
   |
   v
VS Code extension: matches the session to the window open on that folder,
updates the title, status bar, notifications and voice, then deletes the file
```

Hooks run in the background so they never slow Claude down, and write nothing when no VS Code window with the extension is open.

## Repository

| Path | What it is |
|---|---|
| [`extension/`](extension) | The VS Code extension (TypeScript, no runtime dependencies). |
| [`plugin/`](plugin) | The Claude Code plugin: the hooks that report events to the extension. Generated from `extension/src/hooks.ts`. |
| [`.claude-plugin/marketplace.json`](.claude-plugin/marketplace.json) | Makes this repository a Claude Code plugin marketplace. |
| [`scripts/`](scripts) | `build-plugin.js` regenerates the plugin hooks and syncs versions. |

## Development

```
cd extension
npm install
npm test                       # compiles, then runs the unit tests
npm run package                # builds the .vsix
cd ..
node scripts/build-plugin.js   # regenerates plugin/hooks/hooks.json, syncs versions
claude plugin validate ./plugin && claude plugin validate .
```

Bug reports and pull requests are welcome in [issues](https://github.com/kortescode/Claude-Code-Status-Alerts/issues). Please run `npm test` before sending a change, and attach the output of `Status & Alerts for Claude Code: Show log` to bug reports.

## Privacy and licence

Everything stays on your machine: see [PRIVACY.md](PRIVACY.md). Apache License 2.0, see [LICENSE](LICENSE).

Status & Alerts for Claude Code is an independent project by Henri Hardillier. It is not affiliated with or endorsed by Anthropic.

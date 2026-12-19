# Status & Alerts

See what Claude Code is doing from your taskbar: a status dot in the VS Code window title, the number of background agents still running, and desktop notifications or spoken announcements when Claude finishes or needs you.

```
Capy Planet - Visual Studio Code 🔵       working
Capy Planet - Visual Studio Code 🔵 (2)   done, 2 background agents running
Capy Planet - Visual Studio Code 🟠       needs you
Capy Planet - Visual Studio Code 🔴       error
```

This repository holds both parts:

| Folder | What it is |
|---|---|
| [`extension/`](extension) | The VS Code extension: status logic, window title, status bar, voice, settings. See its [README](extension/README.md). |
| [`plugin/`](plugin) | The Claude Code plugin: the hooks that report events to the extension. |
| `.claude-plugin/marketplace.json` | Makes this repository a Claude Code plugin marketplace. |

## Install

1. Install **Status & Alerts for Claude Code** from the VS Code Marketplace.
2. Either accept the extension's offer to install the hooks, or add the plugin in Claude Code:
   ```
   /plugin marketplace add your-github-user/status-alerts
   /plugin install status-alerts@your-github-user
   ```

## Build

```
cd extension
npm install
npm test             # unit tests (state machine, payload parsing, installer)
npm run package      # builds the .vsix
cd ..
node scripts/build-plugin.js   # regenerates plugin/hooks/hooks.json from extension/src/hooks.ts
```

MIT licence. Independent project, not affiliated with Anthropic.

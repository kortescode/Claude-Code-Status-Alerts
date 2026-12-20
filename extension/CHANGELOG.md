# Changelog

## 0.2.2

- Fixed: a session whose shell moved to a folder outside the project (a temporary folder) was no longer followed, and after two hours its window showed the white dot while Claude was still working. Events now go to the window that follows the session, or where the session was started.
- Fixed: background agents launched while Claude is working are counted at once (🔵(2)), and stay counted when you send a new message.
- When a tool runs while the window shows Claude as idle, the dot goes back to blue.
- The status bar shows the background agents and commands while Claude works.
- Hooks: one more `PostToolUse` hook, for agent launches. The extension updates installed hooks by itself.

## 0.2.1

Documentation only: no change to the extension or the hooks.

- New "The window title" section: where `${claudeCodeStatus}` goes (default title, user settings or a project's `.vscode/settings.json`), with an example.
- New picture showing the window title dot, a desktop notification and a spoken alert together.

## 0.2.0

First public release.

- Window title status through the `${claudeCodeStatus}` title variable: idle (white dot, so you can see the extension is active), working, waiting for you, error, and the number of background agents and commands still running.
- Background commands (a dev server, a long wait) are counted with a white dot once Claude is done, and the "done" alert says they are still running.
- Alerts use the project name written in the workspace's own `window.title` when there is one.
- Status bar item with the same information.
- Desktop notifications on Windows, macOS and Linux. On Windows, they show under Visual Studio Code's name and icon, clicking one brings back the VS Code window of the project, and a new one replaces the previous one.
- Spoken announcements on Windows, macOS and Linux (off by default).
- No notification or voice while you are looking at the window, unless you have not used it for 5 minutes (`focusedIdleMinutes`).
- Built-in messages in twelve languages: English, Chinese, Hindi, Spanish, Arabic, French, Bengali, Portuguese, Russian, Indonesian, German and Japanese, following the VS Code language or, for the voice on Windows, the voice's language.
- Choose your alerts from a picker shown on first run, the status bar item or `Status & Alerts for Claude Code: Choose alerts`.
- Hook installer for `~/.claude/settings.json`, or a Claude Code plugin with the same hooks. Hooks installed by the extension are updated automatically when a new version changes them.

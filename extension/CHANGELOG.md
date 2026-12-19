# Changelog

## 0.2.0

First public release.

- Window title status through the `${claudeCodeStatus}` title variable: working, waiting for you, error, and the number of background agents still running.
- Background commands (a dev server, a long wait) do not keep the dot on, but the "done" alert says they are still running.
- Status bar item with the same information.
- Desktop notifications on Windows, macOS and Linux. On Windows, clicking one brings back the VS Code window of the project, and a new one replaces the previous one.
- Spoken announcements on Windows, macOS and Linux (off by default).
- Built-in messages in twelve languages: English, Chinese, Hindi, Spanish, Arabic, French, Bengali, Portuguese, Russian, Indonesian, German and Japanese, following the VS Code language or, for the voice on Windows, the voice's language.
- Choose your alerts from a picker shown on first run, the status bar item or `Status & Alerts for Claude Code: Choose alerts`.
- Hook installer for `~/.claude/settings.json`, or a Claude Code plugin with the same hooks. Hooks installed by the extension are updated automatically when a new version changes them.

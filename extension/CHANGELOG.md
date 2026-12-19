# Changelog

## 0.2.0

First public release.

- Window title status through the `${claudeCodeStatus}` title variable: working, waiting for you, error, and the number of background agents still running.
- Status bar item with the same information.
- Desktop notifications on Windows, macOS and Linux. On Windows, clicking one brings back the VS Code window of the project, and a new one replaces the previous one.
- Spoken announcements on Windows, macOS and Linux, in English or French (off by default).
- Choose your alerts from a picker shown on first run, the status bar item or `Status & Alerts for Claude Code: Choose alerts`.
- Hook installer for `~/.claude/settings.json`, or a Claude Code plugin with the same hooks. Hooks installed by the extension are updated automatically when a new version changes them.

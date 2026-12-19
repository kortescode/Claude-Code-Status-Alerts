# Privacy

Status & Alerts for Claude Code (the VS Code extension and the Claude Code plugin) collects no data and sends nothing over the network.

- The Claude Code hooks write each event (session id, working folder, and the event details Claude Code passes to hooks) to small files in `~/.claude/status-alerts/events` on your own computer. Nothing is written when no VS Code window with the extension is open.
- The extension reads those files, updates the window title, status bar, notifications and voice, then deletes them within seconds. Files no window claims are deleted after a few minutes.
- Notifications and voice use your operating system's own notification centre and speech engine, locally.
- No analytics, no telemetry, no account.

Questions: open an issue at https://github.com/kortescode/Claude-Code-Status-Alerts/issues

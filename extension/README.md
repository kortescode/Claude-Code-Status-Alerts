# Status & Alerts for Claude Code

See what Claude Code is doing without switching windows. Status & Alerts adds a status dot to the VS Code window title, so you can read it from the Windows taskbar, the macOS Dock menu or any window switcher. It can also show a desktop notification or speak a short announcement when Claude finishes or needs you. You choose which alerts you want.

```
Capy Planet - main.py - Visual Studio Code 🔵        Claude is working
Capy Planet - main.py - Visual Studio Code 🔵 (2)    Claude is done, 2 background agents still running
Capy Planet - main.py - Visual Studio Code 🟠        Claude needs you (permission or question)
Capy Planet - main.py - Visual Studio Code 🔴        The turn ended on an error (rate limit, authentication...)
Capy Planet - main.py - Visual Studio Code           Nothing running
```

## Features

- **Window title status**, per window, through a `${claudeCodeStatus}` title variable. Nothing is written to your projects.
- **Background agent count**: the number goes down as agents finish, including agents launched by other agents.
- **Permission tracking**: when a background agent asks for a permission, the dot turns orange, then goes back to the agent count once you answer.
- **Status bar item** with the same information.
- **Desktop notifications** from your OS. On Windows, clicking one brings back the VS Code window of that project, and a new notification replaces the previous one instead of piling up.
- **Spoken announcements** (off by default) with the project name: "Capy Planet is done", "Capy Planet needs your permission".
- **Quiet when you are looking**: no notification or voice while the window is focused, plus optional quiet hours.
- **Pick your alerts**: window title dot, status bar, notification and voice can each be switched on or off. Run `Status & Alerts for Claude Code: Choose alerts` or click the status bar item.
- **Fully configurable**: symbols, count format, which events alert on each channel, voice, language, speed, volume, custom messages.

## Getting started

1. Install the extension.
2. Accept the prompt to install the Claude Code hooks. They are added to `~/.claude/settings.json` (a backup is kept), or you can use the Claude Code plugin instead:
   ```
   /plugin marketplace add your-github-user/status-alerts
   /plugin install status-alerts@your-github-user
   ```
3. Choose your alerts when asked (window title dot, status bar and notifications are on by default, voice is off).
4. Start a new Claude Code session in a folder open in VS Code.

If you have your own `window.title`, the extension offers to add `${claudeCodeStatus}` to it. You can also place it yourself, for example `"window.title": "${claudeCodeStatus} ${rootName}"` to show the dot first.

## Requirements

- VS Code 1.93 or later.
- Claude Code (terminal or VS Code extension) with hooks enabled.
- Windows: Git for Windows, as the hooks run in Git Bash.
- Notifications: Windows notifications, macOS Notification Centre, `notify-send` on Linux.
- Voice: Windows speech (modern voices such as Julie or Paul, or classic SAPI voices), `say` on macOS, `spd-say` or `espeak` on Linux.

## Settings

| Setting | Default | Description |
|---|---|---|
| `statusAlerts.title.enabled` | `true` | Fill the `${claudeCodeStatus}` title variable |
| `statusAlerts.title.symbols` | 🔵 🔵 🟠 🔴 | Symbol for working, agents, attention and error |
| `statusAlerts.title.agentCount` | `({count})` | Text added while background agents run |
| `statusAlerts.title.prefix` | a space | Text placed before the symbol |
| `statusAlerts.statusBar.enabled` | `true` | Show the status bar item |
| `statusAlerts.notifications.enabled` | `true` | Show desktop notifications |
| `statusAlerts.notifications.announce` | all | Events notified: `done`, `permission`, `question`, `error` |
| `statusAlerts.notifications.sound` | `true` | System notification sound |
| `statusAlerts.voice.enabled` | `false` | Speak announcements |
| `statusAlerts.voice.announce` | all | Events spoken |
| `statusAlerts.voice.chime` | `true` | Short system sound before the voice |
| `statusAlerts.voice.voiceName` | system voice | Voice name or part of it |
| `statusAlerts.voice.rate` / `volume` | `1` / `100` | Speed and volume |
| `statusAlerts.minTurnSeconds` | `30` | Skip "done" alerts for shorter turns |
| `statusAlerts.skipWhenFocused` | `true` | No notification or voice while this window is focused |
| `statusAlerts.quietHours.from` / `to` | none | Hours without notification or voice, for example 23 to 8 |
| `statusAlerts.language` | `auto` | `auto`, `en` or `fr` |
| `statusAlerts.projectName` | workspace name | Name used in alerts |
| `statusAlerts.messages` | built in | Your own messages, with `{project}` and `{count}` |
| `statusAlerts.agents.types` | subagent, teammate, workflow | Background task types counted as agents |

## How it works

Each Claude Code hook writes the event to a small file in `~/.claude/status-alerts/events`. The extension reads it, updates the status of the window whose folder matches the session, then deletes the file. Hooks write nothing when no VS Code window with the extension is open, and run in the background so they never slow Claude down.

## Commands

`Status & Alerts for Claude Code: Choose alerts`, `Check setup`, `Install hooks`, `Remove hooks`, `Add status to window title`, `Test notification`, `Test voice`, `Toggle notifications`, `Toggle voice`, `Reset status`, `Show log`, `Open settings`.

## Privacy

Everything stays on your machine. Event files are deleted within seconds, and no data is sent anywhere.

## Licence

MIT. Status & Alerts is an independent project and is not affiliated with Anthropic.

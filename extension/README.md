# Status & Alerts for Claude Code

See what Claude Code is doing without switching windows. Status & Alerts adds a status dot to the VS Code window title, so you can read it from the Windows taskbar, the macOS Dock menu or any window switcher. It can also show a desktop notification or speak a short announcement when Claude finishes or needs you. You choose which alerts you want.

![Each VS Code window shows its Claude Code status before its title in the Windows taskbar, with a desktop notification and a spoken alert](https://raw.githubusercontent.com/kortescode/Claude-Code-Status-Alerts/main/docs/images/taskbar.png)

```
🔵 main.py - My Project - Visual Studio Code       Claude is working
🔵(2) main.py - My Project - Visual Studio Code    2 background agents or commands running (Claude working or done)
🟠 main.py - My Project - Visual Studio Code       Claude needs you (permission or question)
🔴 main.py - My Project - Visual Studio Code       The turn ended on an error (rate limit, authentication...)
⚪(1) main.py - My Project - Visual Studio Code    Claude is done, 1 background command still running (a dev server...)
⚪ main.py - My Project - Visual Studio Code       Claude is idle (the extension is active in this window)
```

## Features

- **Window title status**, per window, through a `${claudeCodeStatus}` title variable. Nothing is written to your projects.
- **Background count**: the number of background agents and commands running, shown as soon as an agent is launched, while Claude works and once it is done. It goes down as agents finish, including agents launched by other agents. While agents run the dot stays blue; when only background commands are left (a dev server, a long wait), it turns white with their number, and the "done" alert says they are still running.
- **Active indicator**: a white dot shows the extension is running in that window while Claude is idle. Set the `idle` symbol to an empty string to hide it.
- **Permission tracking**: when Claude or a background agent asks for a permission, the dot turns orange, then goes back to blue once you answer.
- **Status bar item** with the same information. Click it to choose your alerts.
- **Desktop notifications** from your operating system. On Windows, clicking one brings back the VS Code window of that project, and a new notification replaces the previous one instead of piling up.
- **Spoken announcements** (off by default) with the project name: "My Project is done", "My Project needs your permission". Built-in messages in twelve languages: English, Chinese, Hindi, Spanish, Arabic, French, Bengali, Portuguese, Russian, Indonesian, German and Japanese.
- **Quiet when you are looking**: no notification or voice while the window is focused (unless you have not touched it for 5 minutes), no "done" alert for short turns, and optional quiet hours.
- **Pick your alerts**: window title dot, status bar, notification and voice can each be switched on or off from `Status & Alerts for Claude Code: Choose alerts`.
- **Fully configurable**: symbols, count format, which events alert on each channel, voice, language, speed, volume, custom messages.

![Desktop notification: My Project needs your permission](https://raw.githubusercontent.com/kortescode/Claude-Code-Status-Alerts/main/docs/images/notification.png)

## Getting started

1. Install the extension.
2. Accept the prompt to install the Claude Code hooks. They are added to `~/.claude/settings.json` (the original file is kept as `settings.json.status-alerts-backup`). If you prefer, use the Claude Code plugin instead and choose "I use the plugin":
   ```
   /plugin marketplace add kortescode/Claude-Code-Status-Alerts
   /plugin install status-alerts@kortescode
   ```
3. Choose your alerts when asked. Window title dot, status bar and notifications are on by default; voice is off.

   ![Choosing alerts: window title dot, status bar, desktop notification, voice](https://raw.githubusercontent.com/kortescode/Claude-Code-Status-Alerts/main/docs/images/picker.png)
4. Start a new Claude Code session in a folder open in VS Code. Sessions that were already running do not see new hooks.

### The window title

The dot comes from the `${claudeCodeStatus}` variable in VS Code's `window.title` setting. It goes at the start of the title, so it stays visible when the taskbar cuts long titles. What to do depends on where your title is set:

- **You never changed the title**: nothing to do. The extension adds `${claudeCodeStatus}` at the start of VS Code's default title.
- **Your own title in your user settings** (`Preferences: Open User Settings (JSON)`): the extension offers to add `${claudeCodeStatus}` at the start. You can also add it yourself.
- **A title for one project** in that project's `.vscode/settings.json`: this setting wins over your user settings, so the variable must be there too. The extension offers to add it in that file. To do it yourself:

  ```json
  {
    "window.title": "${claudeCodeStatus}My Project"
  }
  ```

  Put no space after `${claudeCodeStatus}`: the extension already adds one after the dot (`statusAlerts.title.suffix`). The text after the variable is also the project name used in notifications and spoken alerts, here "My Project". VS Code's own variables work too, for example `"${claudeCodeStatus}${rootName}"`.

To put the dot at the end instead, use `"${rootName}${claudeCodeStatus}"` and set `statusAlerts.title.prefix` to a space and `statusAlerts.title.suffix` to an empty string.

## Requirements

- VS Code 1.93 or later, or an editor based on it (Cursor, VSCodium).
- Claude Code, in the terminal or in the Claude Code VS Code extension.
- Windows: Git for Windows, as the hooks run in Git Bash.
- Notifications: Windows notifications, macOS Notification Centre, `notify-send` on Linux.
- Voice: Windows speech (modern voices such as Julie or Paul, or classic SAPI voices), `say` on macOS, `spd-say` or `espeak` on Linux.

## Settings

| Setting | Default | Description |
|---|---|---|
| `statusAlerts.title.enabled` | `true` | Fill the `${claudeCodeStatus}` title variable |
| `statusAlerts.title.symbols` | ⚪ 🔵 🔵 🟠 🔴 | Symbol for idle, working, agents, attention and error |
| `statusAlerts.title.agentCount` | `({count})` | Text added after the symbol when background agents or commands are still running |
| `statusAlerts.title.prefix` | empty | Text placed before the symbol |
| `statusAlerts.title.suffix` | a space | Text placed after the symbol and count |
| `statusAlerts.statusBar.enabled` | `true` | Show the status bar item |
| `statusAlerts.notifications.enabled` | `true` | Show desktop notifications |
| `statusAlerts.notifications.announce` | all | Events notified: `done`, `permission`, `question`, `error` |
| `statusAlerts.notifications.sound` | `true` | System notification sound |
| `statusAlerts.notifications.windowsAppId` | empty | Windows only, advanced: app the notification is shown under. Empty: Visual Studio Code when installed, else Windows PowerShell |
| `statusAlerts.voice.enabled` | `false` | Speak announcements |
| `statusAlerts.voice.announce` | all | Events spoken |
| `statusAlerts.voice.chime` | `true` | Short system sound before the voice |
| `statusAlerts.voice.voiceName` | system voice | Voice name or part of it |
| `statusAlerts.voice.rate` / `volume` | `1` / `100` | Speed and volume |
| `statusAlerts.minTurnSeconds` | `30` | Skip "done" alerts for shorter turns |
| `statusAlerts.skipWhenFocused` | `true` | No notification or voice while this window is focused |
| `statusAlerts.focusedIdleMinutes` | `5` | Still alert in the focused window after this many minutes without using it (you stepped away); `0` for never |
| `statusAlerts.quietHours.from` / `to` | none | Hours without notification or voice, for example 23 to 8 |
| `statusAlerts.repeatSeconds` | `20` | Do not repeat the same alert for a session within this time |
| `statusAlerts.language` | `auto` | `auto` (VS Code language, or the voice's language on Windows), or `en`, `zh`, `hi`, `es`, `ar`, `fr`, `bn`, `pt`, `ru`, `id`, `de`, `ja` |
| `statusAlerts.projectName` | from the title | Name used in alerts. By default the text of this workspace's own `window.title` (for example `"${claudeCodeStatus}Musicae"` gives "Musicae"), else the workspace name |
| `statusAlerts.messages` | built in | Your own messages, with `{project}` and `{count}` |
| `statusAlerts.agents.types` | subagent, teammate, workflow | Background task types counted as agents; other tasks (commands, monitors) are counted with the white dot and mentioned in the "done" alert |
| `statusAlerts.staleMinutes` | `120` | Forget a session after this long without any event |

## Commands

All commands are under `Status & Alerts for Claude Code` in the Command Palette: `Choose alerts`, `Check setup`, `Install hooks`, `Remove hooks`, `Add status to window title`, `Test notification`, `Test voice`, `Toggle notifications`, `Toggle voice`, `Reset status`, `Show log`, `Open settings`.

## Troubleshooting

- **No dot in the title.** Run `Check setup`. If you use VS Code profiles, make sure the extension is installed in the profile of that window. If your workspace or user settings define `window.title`, it must contain `${claudeCodeStatus}`.
- **Nothing happens in a Claude Code session.** Hooks only apply to sessions started after they were installed: start a new session. The session folder must be open in the VS Code window (the folder itself or a subfolder).
- **The dot stays on.** Run `Reset status`. Sessions closed without notice are forgotten after `staleMinutes`.
- **The voice speaks the wrong language.** Set `statusAlerts.language`, and install a system voice for that language (Windows: Settings > Time & language > Speech). Languages that are not built in fall back to English; use `statusAlerts.messages` to write your own.
- **No notification or voice.** Use `Test notification` and `Test voice`, and check that the window is not focused (`skipWhenFocused`) and that the turn lasted longer than `minTurnSeconds`.
- **`CLAUDE_CONFIG_DIR`.** If you set it, set it for VS Code too, so the hooks and the extension use the same folder.
- **Remote windows** (SSH, WSL, dev containers) are not supported yet.
- **Anything else.** Run `Show log` and attach its output to an [issue](https://github.com/kortescode/Claude-Code-Status-Alerts/issues). The log only contains event kinds and short session ids.

## How it works

Each Claude Code hook writes the event to a small file in `~/.claude/status-alerts/events`. The extension reads it, updates the status of the window whose folder matches the session, then deletes the file. Hooks write nothing when no VS Code window with the extension is open, and run in the background so they never slow Claude down.

## Uninstall

Run `Status & Alerts for Claude Code: Remove hooks` first, then uninstall the extension. If you used the plugin, run `/plugin uninstall status-alerts@kortescode` in Claude Code.

## Privacy

Everything stays on your machine. Event files are readable by you only, deleted within seconds by the window that handles them (after a few minutes if no window does), and no data is sent anywhere. See the [privacy policy](https://github.com/kortescode/Claude-Code-Status-Alerts/blob/main/PRIVACY.md).

## Licence

Apache License 2.0. Status & Alerts for Claude Code is an independent project by Henri Hardillier. It is not affiliated with or endorsed by Anthropic.

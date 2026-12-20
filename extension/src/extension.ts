import * as path from 'path';
import * as vscode from 'vscode';
import { AlertSettings, allMessages, CATEGORY, decideAlert, Language, languageOf, LANGUAGES, message, nameFromTitle } from './alerts';
import { EventOrigin, EventWatcher, HookEvent, isInside, transcriptInFolder } from './events';
import { gitBashFound, hookStatus, installHooks, uninstallHooks } from './installer';
import { EDITOR_APP_IDS, notify } from './notify';
import { Announcement, combine, newSession, Session, step, StepResult } from './state';
import { speak } from './voice';

const TITLE_VARIABLE = 'claudeCodeStatus';
const TITLE_CONTEXT_KEY = 'statusAlerts.title';
const DEFAULT_TITLE = '${claudeCodeStatus}${dirty}${activeEditorShort}${separator}${rootName}${separator}${profileName}${separator}${appName}';

let output: vscode.OutputChannel;
let statusBar: vscode.StatusBarItem;
const sessions = new Map<string, Session>();
/** Folder of each session, for notification clicks. */
const sessionFolders = new Map<string, string>();
/** Last time you used this window (VS Code reports inactivity after a few seconds without keyboard or mouse). */
let lastActive = Date.now();
/** Last time each announcement was given, per session. */
const lastGiven = new Map<string, number>();

function cfg(): vscode.WorkspaceConfiguration {
  return vscode.workspace.getConfiguration('statusAlerts');
}

function log(msg: string): void {
  output?.appendLine(`[${new Date().toLocaleTimeString()}] ${msg}`);
}

/** Name used in messages: the setting, else the name in this workspace's own window.title, else the workspace name. */
function projectName(): string {
  const custom = cfg().get<string>('projectName', '').trim();
  if (custom) {
    return custom;
  }
  // Like the projectName setting, a name coming from the workspace is ignored in Restricted Mode
  const fromTitle = vscode.workspace.isTrusted
    ? nameFromTitle(vscode.workspace.getConfiguration('window').inspect<string>('title')?.workspaceValue)
    : undefined;
  if (fromTitle) {
    return fromTitle;
  }
  const folder = vscode.workspace.workspaceFolders?.[0];
  return (vscode.workspace.name || (folder ? path.basename(folder.uri.fsPath) : 'Claude')).replace(/\s*\(Workspace\)$/i, '');
}

/** The folder of this window a session belongs to: where it was started (from its transcript path), else its cwd. */
function folderOf(e: { cwd: string; transcriptPath: string }): string | undefined {
  const folders = (vscode.workspace.workspaceFolders ?? []).filter((f) => f.uri.scheme === 'file');
  return (
    folders.find((f) => e.transcriptPath && transcriptInFolder(e.transcriptPath, f.uri.fsPath))?.uri.fsPath ??
    (e.cwd ? folderFor(e.cwd) : undefined)
  );
}

/** Events of the sessions this window follows are its own wherever their cwd is (Claude's shell can cd elsewhere). */
function accepts(o: EventOrigin): boolean {
  return (o.sessionId !== '' && sessions.has(o.sessionId)) || folderOf(o) !== undefined;
}

function folderFor(cwd: string): string | undefined {
  return (vscode.workspace.workspaceFolders ?? []).find((f) => f.uri.scheme === 'file' && isInside(cwd, f.uri.fsPath))?.uri
    .fsPath;
}

// ---------------------------------------------------------------- display

function render(): void {
  const status = combine(sessions.values());
  const c = cfg();

  // Window title variable. The count is everything running in the background: agents (blue dot, while Claude
  // works or once its turn is over) plus background commands (white dot when they are all that is left).
  let title = '';
  if (c.get<boolean>('title.enabled', true)) {
    const symbols = c.get<Record<string, string>>('title.symbols', {});
    const defaults: Record<string, string> = { idle: '⚪', working: '🔵', agents: '🔵', attention: '🟠', error: '🔴' };
    const symbol = symbols[status.state] ?? defaults[status.state] ?? '';
    if (symbol) {
      title = c.get<string>('title.prefix', '') + symbol;
      const count =
        status.state === 'agents' || status.state === 'working'
          ? status.agents + status.tasks
          : status.state === 'idle'
            ? status.tasks
            : 0;
      if (count > 0) {
        title += c.get<string>('title.agentCount', '({count})').replace('{count}', () => String(count));
      }
      title += c.get<string>('title.suffix', ' ');
    }
  }
  void vscode.commands.executeCommand('setContext', TITLE_CONTEXT_KEY, title);

  // Status bar
  if (!c.get<boolean>('statusBar.enabled', true) || sessions.size === 0) {
    statusBar.hide();
    return;
  }
  const plural = (n: number, word: string): string => `${n} ${word}${n > 1 ? 's' : ''}`;
  const tasks = status.tasks > 0 ? plural(status.tasks, 'background command') : '';
  const background = [status.agents > 0 ? plural(status.agents, 'agent') : '', tasks].filter(Boolean).join(', ');
  const text: Record<string, string> = {
    idle: tasks ? `$(check) Claude: ${tasks}` : '$(check) Claude',
    working: background ? `$(sync~spin) Claude: ${background}` : '$(sync~spin) Claude',
    agents: `$(sync~spin) Claude: ${[plural(status.agents, 'agent'), tasks].filter(Boolean).join(', ')}`,
    attention: '$(bell) Claude needs you',
    error: '$(error) Claude error',
  };
  const tooltip: Record<string, string> = {
    idle: tasks ? 'Claude Code is idle, background commands are still running' : 'Claude Code is idle',
    working: background ? 'Claude Code is working, background tasks are running' : 'Claude Code is working',
    agents: 'Claude finished its turn, background agents are still running',
    attention: 'Claude Code is waiting for you (permission or question)',
    error: 'The last turn ended on an error',
  };
  statusBar.text = text[status.state];
  statusBar.tooltip = `${tooltip[status.state]} (${sessions.size} session${sessions.size > 1 ? 's' : ''}). Click to choose alerts.`;
  statusBar.backgroundColor =
    status.state === 'error'
      ? new vscode.ThemeColor('statusBarItem.errorBackground')
      : status.state === 'attention'
        ? new vscode.ThemeColor('statusBarItem.warningBackground')
        : undefined;
  statusBar.show();
}

// ---------------------------------------------------------------- alerts (voice + notification)

function alertSettings(): AlertSettings {
  const c = cfg();
  const all = ['done', 'permission', 'question', 'error'];
  return {
    minTurnSeconds: c.get<number>('minTurnSeconds', 30),
    skipWhenFocused: c.get<boolean>('skipWhenFocused', true),
    focusedIdleMinutes: c.get<number>('focusedIdleMinutes', 5),
    quietFrom: c.get<number | null>('quietHours.from', null),
    quietTo: c.get<number | null>('quietHours.to', null),
    repeatSeconds: c.get<number>('repeatSeconds', 20),
    voice: { enabled: c.get<boolean>('voice.enabled', false), announce: c.get<string[]>('voice.announce', all) },
    notifications: {
      enabled: c.get<boolean>('notifications.enabled', true),
      announce: c.get<string[]>('notifications.announce', all),
    },
  };
}

/** The "language" setting: a built-in language, or 'auto'. */
function languageSetting(): 'auto' | Language {
  const setting = cfg().get<string>('language', 'auto');
  return (LANGUAGES as readonly string[]).includes(setting) ? (setting as Language) : 'auto';
}

/** Language of the notifications: the setting, else the VS Code display language, else English. */
function uiLanguage(): Language {
  const setting = languageSetting();
  return setting !== 'auto' ? setting : (languageOf(vscode.env.language) ?? 'en');
}

/** Gives the alerts for an announcement. `force` skips every filter (test command). */
function alert(a: Announcement, sessionId: string, count: number, turnSeconds?: number, force?: 'voice' | 'notification'): void {
  const c = cfg();
  const key = `${sessionId}:${a}`;
  const decision = force
    ? { voice: force === 'voice', notification: force === 'notification' }
    : decideAlert(
        a,
        {
          turnSeconds,
          focused: vscode.window.state.focused,
          idleSeconds: vscode.window.state.active ? 0 : (Date.now() - lastActive) / 1000,
          hour: new Date().getHours(),
          now: Date.now(),
          lastGiven: lastGiven.get(key),
        },
        alertSettings(),
      );
  if ('skipped' in decision && decision.skipped) {
    log(`Alert ${a} skipped: ${decision.skipped}`);
    return;
  }
  if (!decision.voice && !decision.notification) {
    return;
  }
  lastGiven.set(key, Date.now());

  const project = projectName();
  const overrides = c.get<Record<string, string>>('messages', {});
  const isError = CATEGORY[a] === 'error';

  if (decision.notification) {
    const folder = sessionFolders.get(sessionId) ?? vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? '';
    log(`Notification: ${a}`);
    void notify({
      title: 'Claude Code',
      body: message(a, uiLanguage(), project, count, overrides),
      folder,
      uriScheme: vscode.env.uriScheme,
      // The voice brings its own chime: avoid two sounds at once
      sound: c.get<boolean>('notifications.sound', true) && !decision.voice,
      windowsAppId: c.get<string>('notifications.windowsAppId', ''),
      editorAppId: EDITOR_APP_IDS[vscode.env.appName],
    }).then((ok) => {
      if (!ok) {
        log('Notification could not be shown');
      }
    });
  }

  if (decision.voice) {
    log(`Voice: ${a}`);
    void speak({
      texts: allMessages(a, project, count, overrides),
      language: languageSetting(),
      uiLanguage: vscode.env.language,
      voiceName: c.get<string>('voice.voiceName', ''),
      rate: c.get<number>('voice.rate', 1),
      volume: c.get<number>('voice.volume', 100),
      chime: c.get<boolean>('voice.chime', true),
      isError,
    });
  }
}

// ---------------------------------------------------------------- events

function handle(e: HookEvent): void {
  const id = e.sessionId || 'unknown';
  let s = sessions.get(id);
  if (!s) {
    s = newSession(id, e.time);
    sessions.set(id, s);
  }
  const folder = folderOf(e);
  if (folder) {
    sessionFolders.set(id, folder);
  }
  const agentTypes = cfg().get<string[]>('agents.types', ['subagent', 'teammate', 'workflow']);
  const res: StepResult = step(s, e.kind, e.payload, Date.now(), agentTypes, e.agentId !== '');
  log(`${e.kind} -> ${s.state}${s.state === 'agents' ? ` (${s.agents})` : ''}${s.tasks ? ` +${s.tasks} commands` : ''} [${id.slice(0, 8)}]`);

  if (res.ended) {
    sessions.delete(id);
    sessionFolders.delete(id);
  }
  render();
  if (res.announce) {
    alert(res.announce, id, res.count ?? s.agents, res.turnSeconds);
  }
}

/** Forgets sessions silent for too long (Claude Code closed without SessionEnd). */
function sweepStale(): void {
  const maxAge = cfg().get<number>('staleMinutes', 120) * 60_000;
  let changed = false;
  for (const [id, s] of sessions) {
    if (Date.now() - s.lastEvent > maxAge) {
      sessions.delete(id);
      sessionFolders.delete(id);
      changed = true;
    }
  }
  if (changed) {
    render();
  }
}

// ---------------------------------------------------------------- choosing alerts

async function chooseAlerts(): Promise<boolean> {
  const c = cfg();
  const items: (vscode.QuickPickItem & { setting: string })[] = [
    { label: '$(symbol-color) Window title dot', description: '⚪ 🔵 🟠 🔴 at the start of the title, visible from the taskbar', setting: 'title.enabled' },
    { label: '$(layout-statusbar) Status bar', description: 'Claude status at the bottom of the window', setting: 'statusBar.enabled' },
    { label: '$(bell) Desktop notification', description: 'OS notification; on Windows, click it to return to the project', setting: 'notifications.enabled' },
    { label: '$(unmute) Voice', description: '"My Project is done", spoken by your system voice', setting: 'voice.enabled' },
  ];
  const defaults: Record<string, boolean> = {
    'title.enabled': true,
    'statusBar.enabled': true,
    'notifications.enabled': true,
    'voice.enabled': false,
  };
  const qp = vscode.window.createQuickPick<(typeof items)[number]>();
  qp.title = 'Status & Alerts: how should Claude Code alert you?';
  qp.placeholder = 'Tick the alerts you want, then press Enter';
  qp.canSelectMany = true;
  qp.items = items;
  qp.selectedItems = items.filter((i) => c.get<boolean>(i.setting, defaults[i.setting]));
  const picked = await new Promise<readonly (typeof items)[number][] | undefined>((resolve) => {
    qp.onDidAccept(() => {
      resolve(qp.selectedItems);
      qp.hide();
    });
    qp.onDidHide(() => resolve(undefined));
    qp.show();
  });
  qp.dispose();
  if (!picked) {
    return false;
  }
  for (const i of items) {
    await c.update(i.setting, picked.includes(i), vscode.ConfigurationTarget.Global);
  }
  void vscode.window.showInformationMessage(
    `Status & Alerts alerts: ${picked.length ? picked.map((p) => p.label.replace(/\$\([^)]+\)\s*/, '')).join(', ') : 'none'}.`,
  );
  return true;
}

// ---------------------------------------------------------------- setup prompts

async function checkHooks(ctx: vscode.ExtensionContext, interactive: boolean): Promise<void> {
  const st = hookStatus();
  if (st.error) {
    void vscode.window.showWarningMessage(`Status & Alerts could not read ~/.claude/settings.json: ${st.error}`);
    return;
  }
  if (st.installed && st.pluginEnabled) {
    if (!interactive && ctx.globalState.get<boolean>('duplicateHooksKept')) {
      return;
    }
    const pick = await vscode.window.showWarningMessage(
      'Status & Alerts hooks are installed twice (in settings.json and through the Claude Code plugin). Remove the copy in settings.json?',
      'Remove',
      'Keep both',
    );
    if (pick === 'Remove') {
      await runUninstall();
    } else if (pick === 'Keep both') {
      await ctx.globalState.update('duplicateHooksKept', true);
    }
    return;
  }
  if (st.installed && !st.upToDate) {
    // Hooks installed by an earlier version: replace them with this version's (backup kept)
    try {
      installHooks();
      log('Hooks updated');
      void vscode.window.showInformationMessage(
        'Status & Alerts updated its Claude Code hooks. They apply to Claude Code sessions started from now on.',
      );
    } catch (e) {
      void vscode.window.showErrorMessage(`Status & Alerts could not update the hooks: ${String(e)}`);
    }
    return;
  }
  if (st.installed || st.pluginEnabled) {
    if (interactive) {
      void vscode.window.showInformationMessage(
        st.installed ? 'Status & Alerts hooks are installed.' : 'Status & Alerts hooks come from the Claude Code plugin.',
      );
    }
    return;
  }
  if (!interactive && (ctx.globalState.get<boolean>('hooksPromptDismissed') || snoozed(ctx, 'hooksPromptClosed'))) {
    return;
  }
  const pick = await vscode.window.showInformationMessage(
    'Status & Alerts needs Claude Code hooks to know what Claude is doing. Add them to ~/.claude/settings.json? (The original file is backed up.)',
    'Install hooks',
    'I use the plugin',
    'Not now',
  );
  if (pick === 'Install hooks') {
    await runInstall();
  } else if (pick === 'I use the plugin') {
    await ctx.globalState.update('hooksPromptDismissed', true);
    void vscode.window.showInformationMessage(
      'In Claude Code: /plugin marketplace add kortescode/Claude-Code-Status-Alerts then /plugin install status-alerts@kortescode',
    );
  } else if (pick === 'Not now') {
    await ctx.globalState.update('hooksPromptDismissed', true);
  } else {
    await ctx.globalState.update('hooksPromptClosed', Date.now());
  }
}

/** A prompt closed without an answer is not shown again for a day (several windows often start together). */
function snoozed(ctx: vscode.ExtensionContext, key: string): boolean {
  return Date.now() - ctx.globalState.get<number>(key, 0) < 24 * 3600_000;
}

async function runInstall(): Promise<void> {
  if (!gitBashFound()) {
    void vscode.window.showWarningMessage(
      'Status & Alerts hooks run in Git Bash, which was not found. Install Git for Windows (https://git-scm.com) so Claude Code can run them.',
    );
  }
  try {
    installHooks();
    void vscode.window.showInformationMessage('Status & Alerts hooks installed. They apply to Claude Code sessions started from now on.');
    log('Hooks installed');
  } catch (e) {
    void vscode.window.showErrorMessage(`Status & Alerts could not install the hooks: ${String(e)}`);
  }
}

async function runUninstall(): Promise<void> {
  try {
    uninstallHooks();
    void vscode.window.showInformationMessage('Status & Alerts hooks removed from ~/.claude/settings.json.');
    log('Hooks removed');
  } catch (e) {
    void vscode.window.showErrorMessage(`Status & Alerts could not remove the hooks: ${String(e)}`);
  }
}

async function checkTitle(ctx: vscode.ExtensionContext, interactive: boolean): Promise<void> {
  if (!cfg().get<boolean>('title.enabled', true)) {
    return;
  }
  const win = vscode.workspace.getConfiguration('window');
  const current = win.get<string>('title', DEFAULT_TITLE);
  if (current.includes(`\${${TITLE_VARIABLE}}`)) {
    if (interactive) {
      void vscode.window.showInformationMessage('Your window title already shows the Claude status.');
    }
    return;
  }
  if (!interactive && (ctx.globalState.get<boolean>('titlePromptDismissed') || snoozed(ctx, 'titlePromptClosed'))) {
    return;
  }
  const pick = await vscode.window.showInformationMessage(
    'Your window.title setting does not include the Claude status. Add ${claudeCodeStatus} at the start?',
    'Add',
    'Not now',
  );
  if (pick === 'Add') {
    const inspected = win.inspect<string>('title');
    const target =
      inspected?.workspaceValue !== undefined ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global;
    await win.update('title', `\${${TITLE_VARIABLE}}${current}`, target);
  } else if (pick === 'Not now') {
    await ctx.globalState.update('titlePromptDismissed', true);
  } else if (!pick) {
    await ctx.globalState.update('titlePromptClosed', Date.now());
  }
}

async function firstRun(ctx: vscode.ExtensionContext): Promise<void> {
  await checkHooks(ctx, false);
  if (!ctx.globalState.get<boolean>('alertsChosen') && !snoozed(ctx, 'alertsPromptClosed')) {
    const pick = await vscode.window.showInformationMessage(
      'Status & Alerts: choose how Claude Code alerts you (window title dot, status bar, desktop notification, voice).',
      'Choose',
      'Keep defaults',
    );
    if (pick === 'Choose') {
      await chooseAlerts();
    }
    if (pick) {
      await ctx.globalState.update('alertsChosen', true);
    } else {
      await ctx.globalState.update('alertsPromptClosed', Date.now());
    }
  }
  await checkTitle(ctx, false);
}

// ---------------------------------------------------------------- activation

let watcher: EventWatcher | undefined;

export function activate(ctx: vscode.ExtensionContext): void {
  output = vscode.window.createOutputChannel('Status & Alerts');
  statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 50);
  statusBar.command = 'statusAlerts.chooseAlerts';
  ctx.subscriptions.push(output, statusBar);

  // ${claudeCodeStatus} variable for window.title (VS Code 1.93+)
  void vscode.commands.executeCommand('setContext', TITLE_CONTEXT_KEY, '');
  vscode.commands.executeCommand('registerWindowTitleVariable', TITLE_VARIABLE, TITLE_CONTEXT_KEY).then(undefined, (e) =>
    log(`registerWindowTitleVariable failed: ${String(e)}`),
  );

  watcher = new EventWatcher(accepts, handle, log);
  try {
    watcher.start();
  } catch (e) {
    log(`Could not start the event watcher: ${String(e)}`);
  }
  const sweep = setInterval(sweepStale, 60_000);
  ctx.subscriptions.push({ dispose: () => clearInterval(sweep) }, { dispose: () => watcher?.dispose() });

  ctx.subscriptions.push(
    vscode.commands.registerCommand('statusAlerts.chooseAlerts', chooseAlerts),
    vscode.commands.registerCommand('statusAlerts.installHooks', runInstall),
    vscode.commands.registerCommand('statusAlerts.uninstallHooks', runUninstall),
    vscode.commands.registerCommand('statusAlerts.checkSetup', async () => {
      await checkHooks(ctx, true);
      await checkTitle(ctx, true);
    }),
    vscode.commands.registerCommand('statusAlerts.addToTitle', () => checkTitle(ctx, true)),
    vscode.commands.registerCommand('statusAlerts.testVoice', () => alert('done', 'test', 0, undefined, 'voice')),
    vscode.commands.registerCommand('statusAlerts.testNotification', () =>
      alert('permission', 'test', 0, undefined, 'notification'),
    ),
    vscode.commands.registerCommand('statusAlerts.toggleVoice', async () => {
      const on = !cfg().get<boolean>('voice.enabled', false);
      await cfg().update('voice.enabled', on, vscode.ConfigurationTarget.Global);
      void vscode.window.showInformationMessage(`Status & Alerts voice ${on ? 'on' : 'off'}.`);
    }),
    vscode.commands.registerCommand('statusAlerts.toggleNotifications', async () => {
      const on = !cfg().get<boolean>('notifications.enabled', true);
      await cfg().update('notifications.enabled', on, vscode.ConfigurationTarget.Global);
      void vscode.window.showInformationMessage(`Status & Alerts notifications ${on ? 'on' : 'off'}.`);
    }),
    vscode.commands.registerCommand('statusAlerts.reset', () => {
      sessions.clear();
      sessionFolders.clear();
      render();
    }),
    vscode.commands.registerCommand('statusAlerts.showLog', () => output.show()),
    vscode.commands.registerCommand('statusAlerts.openSettings', () =>
      vscode.commands.executeCommand('workbench.action.openSettings', 'statusAlerts'),
    ),
    vscode.window.onDidChangeWindowState(() => {
      // Fires when you start or stop using the window: either way, you were there just now
      lastActive = Date.now();
    }),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('statusAlerts')) {
        render();
      }
    }),
  );

  render();
  void firstRun(ctx);
  log('Status & Alerts started');
}

export function deactivate(): void {
  watcher?.dispose();
  watcher = undefined;
}

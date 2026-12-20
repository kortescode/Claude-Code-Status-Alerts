/* Plain Node tests (no VS Code needed): node out/test/state.test.js */
import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { AlertSettings, allMessages, decideAlert, inQuietHours, languageOf, LANGUAGES, message, MESSAGES, nameFromTitle } from '../alerts';
import { isInside, parsePayload, transcriptInFolder } from '../events';
import { spawnSync } from 'child_process';
import { escapeMarkup, escapeXml, folderUri, toastTag, toastXml } from '../notify';
import { EventKind, hookCommand } from '../hooks';
import { WINDOWS_SCRIPT } from '../voice';
import { combine, countAgents, newSession, Session, step } from '../state';

const TYPES = ['subagent', 'teammate', 'workflow'];
let passed = 0;

function test(name: string, fn: () => void): void {
  try {
    fn();
    passed++;
    console.log(`  ok   ${name}`);
  } catch (e) {
    console.error(`  FAIL ${name}\n${String((e as Error).stack ?? e)}`);
    process.exitCode = 1;
  }
}

const agent = (status = 'running', type = 'subagent') => ({ type, status });
const tasks = (...t: object[]) => ({ background_tasks: t });

function show(s: Session): string {
  return s.state === 'agents' ? `agents(${s.agents})` : s.state;
}

/** Runs a scenario and checks the state after each step. */
function scenario(steps: [EventKind, object | undefined, string][]): void {
  const s = newSession('x', 0);
  let t = 0;
  for (const [kind, payload, expected] of steps) {
    t += 2000; // longer than RESUME_GRACE_MS
    step(s, kind, payload, t, TYPES);
    assert.strictEqual(show(s), expected, `after ${kind}`);
  }
}

console.log('state machine');

test('two agents, one spawning a nested agent, permission in between', () =>
  scenario([
    ['prompt', undefined, 'working'],
    ['stop', tasks(agent(), agent()), 'agents(2)'],
    ['subidle', tasks(agent(), agent()), 'agents(2)'], // nested agent finished
    ['subidle', tasks(agent('completed'), agent()), 'agents(1)'],
    ['permission', undefined, 'attention'],
    ['resume', undefined, 'agents(1)'],
    ['subidle', tasks(agent('completed')), 'idle'],
    ['prompt', undefined, 'working'], // report handed back to Claude
    ['stop', tasks(), 'idle'],
  ]));

test('agent asks permission while Claude is still working', () =>
  scenario([
    ['prompt', undefined, 'working'],
    ['permission', undefined, 'attention'],
    ['stop', tasks(agent()), 'attention'],
    ['resume', undefined, 'agents(1)'],
    ['subidle', tasks(), 'idle'],
  ]));

test('permission refused, agent finishes anyway', () =>
  scenario([
    ['prompt', undefined, 'working'],
    ['stop', tasks(agent()), 'agents(1)'],
    ['permission', undefined, 'attention'],
    ['subidle', tasks(), 'idle'],
  ]));

test('nested agents listed as well', () =>
  scenario([
    ['prompt', undefined, 'working'],
    ['stop', tasks(agent(), agent(), agent()), 'agents(3)'],
    ['subidle', tasks(agent(), agent()), 'agents(2)'],
    ['subidle', tasks(agent()), 'agents(1)'],
    ['subidle', tasks(), 'idle'],
  ]));

test('foreground subagent ending while Claude works changes nothing', () =>
  scenario([
    ['prompt', undefined, 'working'],
    ['subidle', tasks(), 'working'],
    ['stop', tasks(), 'idle'],
  ]));

test('background shell alone does not count', () =>
  scenario([
    ['prompt', undefined, 'working'],
    ['stop', tasks(agent('running', 'shell')), 'idle'],
  ]));

test('permission while Claude works, approved', () =>
  scenario([
    ['prompt', undefined, 'working'],
    ['permission', undefined, 'attention'],
    ['resume', undefined, 'working'],
    ['stop', tasks(), 'idle'],
  ]));

test('permission asked by a background task while Claude is idle goes back to idle', () =>
  scenario([
    ['prompt', undefined, 'working'],
    ['stop', tasks(), 'idle'],
    ['permission', undefined, 'attention'],
    ['resume', undefined, 'idle'],
  ]));

test('error stays until the next prompt', () =>
  scenario([
    ['prompt', undefined, 'working'],
    ['failure-ratelimit', undefined, 'error'],
    ['resume', undefined, 'error'],
    ['prompt', undefined, 'working'],
  ]));

test('interrupt with agents running', () =>
  scenario([
    ['prompt', undefined, 'working'],
    ['interrupt', tasks(agent()), 'agents(1)'],
  ]));

test('background commands are announced but do not keep the dot on', () => {
  const s = newSession('x', 0);
  step(s, 'prompt', undefined, 1000, TYPES);
  const r = step(s, 'stop', tasks(agent('running', 'shell'), agent('running', 'shell'), agent('completed', 'monitor')), 2000, TYPES);
  assert.strictEqual(show(s), 'idle');
  assert.strictEqual(r.announce, 'doneTasks');
  assert.strictEqual(r.count, 2);
  step(s, 'prompt', undefined, 3000, TYPES);
  const r2 = step(s, 'stop', tasks(agent(), agent('running', 'shell')), 4000, TYPES);
  assert.strictEqual(show(s), 'agents(1)');
  assert.strictEqual(r2.announce, 'doneAgents'); // agents take precedence
});

test('background commands are counted at each end of turn', () => {
  const s = newSession('x', 0);
  step(s, 'prompt', undefined, 1000, TYPES);
  step(s, 'stop', tasks(agent('running', 'shell'), agent('running', 'monitor')), 2000, TYPES);
  assert.strictEqual(s.tasks, 2);
  step(s, 'prompt', undefined, 3000, TYPES);
  assert.strictEqual(s.tasks, 2); // still running while Claude works
  step(s, 'subidle', { agent_type: 'x' }, 3500, TYPES); // no task list: count kept
  assert.strictEqual(s.tasks, 2);
  step(s, 'stop', tasks(agent(), agent('completed', 'shell'), agent('running', 'monitor')), 4000, TYPES);
  assert.strictEqual(s.tasks, 1);
  step(s, 'subidle', tasks(), 5000, TYPES);
  assert.strictEqual(show(s), 'idle');
  assert.strictEqual(s.tasks, 0);
  step(s, 'prompt', undefined, 6000, TYPES);
  step(s, 'interrupt', tasks(agent('running', 'shell')), 7000, TYPES);
  assert.strictEqual(s.tasks, 1);
});

test('compaction in the middle of a turn keeps the turn going', () => {
  const s = newSession('x', 0);
  step(s, 'prompt', undefined, 1000, TYPES);
  step(s, 'session-start', { source: 'compact' }, 5000, TYPES);
  assert.strictEqual(show(s), 'working');
  assert.strictEqual(step(s, 'stop', tasks(), 61000, TYPES).turnSeconds, 60);
  s.tasks = 2;
  step(s, 'session-start', { source: 'resume' }, 62000, TYPES);
  assert.strictEqual(s.tasks, 0);
});

test('interrupt without a task list keeps the command count, agents come back at their SubagentStop', () => {
  const s = newSession('x', 0);
  step(s, 'prompt', undefined, 1000, TYPES);
  step(s, 'stop', tasks(agent('running', 'shell')), 2000, TYPES);
  step(s, 'prompt', undefined, 3000, TYPES);
  step(s, 'interrupt', { reason: 'user' }, 4000, TYPES);
  assert.strictEqual(show(s), 'idle');
  assert.strictEqual(s.tasks, 1);
  step(s, 'subidle', tasks(agent(), agent('completed'), agent('running', 'shell')), 5000, TYPES);
  assert.strictEqual(show(s), 'agents(1)');
});

test('PostToolUse right after a permission request does not clear it', () => {
  const s = newSession('x', 0);
  step(s, 'prompt', undefined, 1000, TYPES);
  step(s, 'permission', undefined, 2000, TYPES);
  step(s, 'resume', undefined, 2300, TYPES); // tool that finished just before
  assert.strictEqual(show(s), 'attention');
  step(s, 'resume', undefined, 9000, TYPES); // answered
  assert.strictEqual(show(s), 'working');
});

const launched = { tool_name: 'Agent', tool_response: { isAsync: true, status: 'async_launched', agentId: 'a1' } };

test('agents launched while Claude works are counted at once and survive the next prompt', () => {
  const s = newSession('x', 0);
  step(s, 'prompt', undefined, 1000, TYPES);
  step(s, 'launch', launched, 2000, TYPES);
  step(s, 'launch', launched, 3000, TYPES);
  step(s, 'launch', { tool_name: 'Agent', tool_response: { status: 'completed' } }, 3500, TYPES); // foreground agent
  assert.strictEqual(s.agents, 2);
  assert.deepStrictEqual(combine([s]), { state: 'working', agents: 2, tasks: 0 });
  step(s, 'subidle', tasks(agent('completed'), agent()), 4000, TYPES);
  assert.strictEqual(s.agents, 1);
  step(s, 'prompt', undefined, 5000, TYPES); // the finished agent reports back
  assert.strictEqual(show(s), 'working');
  assert.strictEqual(s.agents, 1);
  step(s, 'stop', tasks(agent()), 6000, TYPES);
  assert.strictEqual(show(s), 'agents(1)');
});

test('SubagentStop without a task list changes nothing', () => {
  const s = newSession('x', 0);
  step(s, 'prompt', undefined, 1000, TYPES);
  step(s, 'stop', tasks(agent(), agent()), 2000, TYPES);
  step(s, 'subidle', undefined, 3000, TYPES); // payload cut by the size limit
  assert.strictEqual(show(s), 'agents(2)');
});

test('a tool used after the turn looked over means someone is working', () => {
  const s = newSession('x', 0);
  step(s, 'resume', undefined, 1000, TYPES); // Claude itself: its prompt event went missing
  assert.strictEqual(show(s), 'working');
  assert.strictEqual(step(s, 'stop', tasks(), 31000, TYPES).turnSeconds, 30);
  step(s, 'resume', undefined, 32000, TYPES, true); // an agent nobody counted
  assert.strictEqual(show(s), 'agents(1)');
  step(s, 'resume', undefined, 33000, TYPES, true);
  assert.strictEqual(show(s), 'agents(1)');
  step(s, 'subidle', tasks(), 34000, TYPES);
  assert.strictEqual(show(s), 'idle');
  step(s, 'failure-error', undefined, 35000, TYPES);
  step(s, 'resume', undefined, 36000, TYPES);
  assert.strictEqual(show(s), 'error'); // an error stays until the next prompt
});

test('permission while agents run in the background: their count stays', () => {
  const s = newSession('x', 0);
  step(s, 'prompt', undefined, 1000, TYPES);
  step(s, 'launch', launched, 2000, TYPES);
  step(s, 'permission', undefined, 3000, TYPES);
  step(s, 'resume', undefined, 9000, TYPES);
  assert.strictEqual(show(s), 'working');
  assert.strictEqual(s.agents, 1);
});

test('stop reports turn duration and announcement', () => {
  const s = newSession('x', 0);
  step(s, 'prompt', undefined, 1000, TYPES);
  const r = step(s, 'stop', tasks(agent()), 46000, TYPES);
  assert.strictEqual(r.announce, 'doneAgents');
  assert.strictEqual(r.turnSeconds, 45);
  const r2 = step(s, 'stop', tasks(), 47000, TYPES); // duplicate stop: no duration
  assert.strictEqual(r2.turnSeconds, undefined);
});

test('session-end asks to forget the session', () => {
  const s = newSession('x', 0);
  assert.strictEqual(step(s, 'session-end', undefined, 1, TYPES).ended, true);
});

test('countAgents ignores finished tasks and odd input', () => {
  assert.strictEqual(countAgents(tasks(agent(), agent('Completed'), agent('killed'), agent('running', 'monitor')), TYPES), 1);
  assert.strictEqual(countAgents(undefined, TYPES), 0);
  assert.strictEqual(countAgents({ background_tasks: 'x' }, TYPES), 0);
  assert.strictEqual(countAgents(tasks(agent('running', 'shell')), [...TYPES, 'shell']), 1);
});

test('combine: most urgent state wins, agents are summed', () => {
  const a = newSession('a', 0);
  const b = newSession('b', 0);
  a.state = 'agents';
  a.agents = 2;
  b.state = 'agents';
  b.agents = 1;
  b.tasks = 2;
  assert.deepStrictEqual(combine([a, b]), { state: 'agents', agents: 3, tasks: 2 });
  b.state = 'attention';
  assert.strictEqual(combine([a, b]).state, 'attention');
  assert.deepStrictEqual(combine([]), { state: 'idle', agents: 0, tasks: 0 });
});

console.log('events');

test('parsePayload reads a full payload', () => {
  const p = parsePayload('{"session_id":"abc","cwd":"C:\\\\Users\\\\henri\\\\Capy","hook_event_name":"Stop"}');
  assert.strictEqual(p.sessionId, 'abc');
  assert.strictEqual(p.cwd, 'C:\\Users\\henri\\Capy');
  assert.ok(p.payload);
});

test('parsePayload reads a payload cut by the size limit', () => {
  const full = JSON.stringify({ session_id: 's1', transcript_path: 'x', cwd: '/home/h/proj', tool_response: 'y'.repeat(9000) });
  const p = parsePayload(full.slice(0, 200));
  assert.strictEqual(p.sessionId, 's1');
  assert.strictEqual(p.cwd, '/home/h/proj');
  assert.strictEqual(p.transcriptPath, 'x');
  assert.strictEqual(p.agentId, '');
  assert.strictEqual(p.payload, undefined);
  const sub = JSON.stringify({ session_id: 's1', cwd: '/tmp', agent_id: 'a7', agent_type: 'general-purpose', tool_response: 'y'.repeat(9000) });
  assert.strictEqual(parsePayload(sub.slice(0, 300)).agentId, 'a7');
  assert.strictEqual(parsePayload(sub).agentId, 'a7');
});

test('transcriptInFolder finds the folder a session was started in', () => {
  const win = 'C:\\Users\\henri\\.claude\\projects\\c--Users-henri-Documents-Projets-Status-Alerts-for-Claude-Code\\0d52.jsonl';
  const folder = process.platform === 'win32' ? 'c:\\Users\\henri\\Documents\\Projets\\Status Alerts for Claude Code' : 'c:/Users/henri/Documents/Projets/Status Alerts for Claude Code';
  assert.ok(transcriptInFolder(win, folder));
  assert.ok(!transcriptInFolder(win, folder.replace('Status Alerts', 'Status')));
  assert.ok(transcriptInFolder('/home/h/.claude/projects/-home-h-my-app/s.jsonl', '/home/h/my.app/'));
  assert.ok(!transcriptInFolder('/home/h/.claude/projects/-home-h-my-app-2/s.jsonl', '/home/h/my-app'));
  assert.ok(!transcriptInFolder('', '/home/h/my-app'));
});

test('isInside matches folders and subfolders only', () => {
  const base = path.join(os.tmpdir(), 'proj');
  assert.ok(isInside(base, base));
  assert.ok(isInside(path.join(base, 'src'), base));
  assert.ok(!isInside(base + '-other', base));
});

console.log('installer');

test('install keeps other settings and hooks, uninstall restores them', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-'));
  process.env.CLAUDE_CONFIG_DIR = dir;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const inst = require('../installer') as typeof import('../installer');
  const file = path.join(dir, 'settings.json');
  const original = {
    cleanupPeriodDays: 36500,
    permissions: { defaultMode: 'auto' },
    hooks: {
      PostToolUse: [{ matcher: 'Edit|Write', hooks: [{ type: 'command', command: 'python ruff_format.py' }] }],
    },
    enabledPlugins: { 'keep-awake@claude-keep-awake': true },
  };
  fs.writeFileSync(file, JSON.stringify(original, null, 2));

  assert.strictEqual(inst.hookStatus().installed, false);
  inst.installHooks();
  inst.installHooks(); // twice: no duplicates
  const after = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.strictEqual(after.cleanupPeriodDays, 36500);
  assert.strictEqual(after.hooks.PostToolUse.length, 3); // ruff + ours (every tool, agent launches)
  assert.strictEqual(after.hooks.Stop.length, 1);
  // The backup is the file as it was before the first change, never overwritten
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(file + '.status-alerts-backup', 'utf8')), original);
  assert.deepStrictEqual(fs.readdirSync(dir).filter((n) => n.endsWith('.tmp')), []);
  assert.strictEqual(inst.hookStatus().installed, true);

  inst.uninstallHooks();
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(file, 'utf8')), original);
  assert.strictEqual(inst.hookStatus().installed, false);

  after.enabledPlugins['status-alerts@kortescode'] = true;
  fs.writeFileSync(file, JSON.stringify(after));
  assert.strictEqual(inst.hookStatus().pluginEnabled, true);
  fs.rmSync(dir, { recursive: true });
});

test('installer leaves look-alike hooks and unknown shapes alone, and updates old hooks', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-'));
  process.env.CLAUDE_CONFIG_DIR = dir;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const inst = require('../installer') as typeof import('../installer');
  const file = path.join(dir, 'settings.json');
  const mine = { type: 'command', command: 'bash ~/tools/status-alerts-report.sh' };
  const odd = { matcher: 'x', note: 'no hooks array' };
  const old = {
    type: 'command',
    command: 'd="${CLAUDE_CONFIG_DIR:-$HOME/.claude}/status-alerts"; if [ -z "$(ls -A "$d/windows")" ]; then exit 0; fi',
  };
  fs.writeFileSync(file, JSON.stringify({ hooks: { Stop: [{ hooks: [mine] }, odd, { hooks: [old] }] } }));

  const before = inst.hookStatus();
  assert.strictEqual(before.installed, true);
  assert.strictEqual(before.upToDate, false);
  inst.installHooks();
  const after = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepStrictEqual(after.hooks.Stop.slice(0, 2), [{ hooks: [mine] }, odd]);
  assert.strictEqual(after.hooks.Stop.length, 3); // the old hook was replaced by the current one
  assert.strictEqual(inst.hookStatus().upToDate, true);
  assert.ok(!fs.existsSync(file + '.status-alerts-tmp'));

  inst.uninstallHooks();
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(file, 'utf8')).hooks.Stop, [{ hooks: [mine] }, odd]);
  fs.rmSync(dir, { recursive: true });
});

/** Git Bash on Windows, sh elsewhere; undefined when not found. */
function findShell(): string | undefined {
  if (process.platform !== 'win32') {
    return '/bin/sh';
  }
  const candidates = [process.env.ProgramFiles, process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs')]
    .filter((p): p is string => !!p)
    .map((p) => path.join(p, 'Git', 'bin', 'bash.exe'));
  return candidates.find((p) => fs.existsSync(p));
}

test('hook writes an event only while a window file was refreshed recently', () => {
  const shell = findShell();
  if (!shell) {
    console.log('       (skipped: no shell found)');
    return;
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-hook-'));
  const root = path.join(dir, 'status-alerts');
  const run = (): string[] => {
    spawnSync(shell, ['-c', hookCommand('stop', 8192)], {
      input: '{"session_id":"s","cwd":"/x"}',
      env: { ...process.env, CLAUDE_CONFIG_DIR: dir.replace(/\\/g, '/') },
    });
    const events = path.join(root, 'events');
    const names = fs.existsSync(events) ? fs.readdirSync(events) : [];
    names.forEach((n) => fs.rmSync(path.join(events, n)));
    return names;
  };
  const now = Math.floor(Date.now() / 1000);
  const windows = path.join(root, 'windows');

  assert.deepStrictEqual(run(), []); // no windows folder
  fs.mkdirSync(windows, { recursive: true });
  fs.writeFileSync(path.join(windows, '1-a'), `${now - 3600}\n`); // window gone for an hour
  assert.deepStrictEqual(run(), []);
  fs.writeFileSync(path.join(windows, '1-a'), String(Date.now())); // milliseconds, not a time in seconds
  assert.deepStrictEqual(run(), []);
  fs.writeFileSync(path.join(windows, '2-b'), `${now}\n`); // live window
  const names = run();
  assert.strictEqual(names.length, 1);
  assert.match(names[0], /^\d+-\d+-stop\.json$/);
  fs.rmSync(dir, { recursive: true });
});


console.log('alerts');

const settings = (over: Partial<AlertSettings> = {}): AlertSettings => ({
  minTurnSeconds: 30,
  skipWhenFocused: true,
  quietFrom: null,
  quietTo: null,
  repeatSeconds: 20,
  voice: { enabled: false, announce: ['done', 'permission', 'question', 'error'] },
  notifications: { enabled: true, announce: ['done', 'permission', 'question', 'error'] },
  ...over,
});
const ctx = { focused: false, hour: 14, now: 100_000 };

test('defaults: notification only, voice off', () => {
  assert.deepStrictEqual(decideAlert('permission', ctx, settings()), { voice: false, notification: true });
});

test('each channel follows its own event list', () => {
  const s = settings({
    voice: { enabled: true, announce: ['error'] },
    notifications: { enabled: true, announce: ['permission'] },
  });
  assert.deepStrictEqual(decideAlert('permission', ctx, s), { voice: false, notification: true });
  assert.deepStrictEqual(decideAlert('ratelimit', ctx, s), { voice: true, notification: false });
  assert.strictEqual(decideAlert('done', { ...ctx, turnSeconds: 60 }, s).skipped, 'channel off for this event');
});

test('short turns, focus, quiet hours and repeats are filtered', () => {
  assert.strictEqual(decideAlert('done', { ...ctx, turnSeconds: 10 }, settings()).skipped, 'short turn');
  assert.strictEqual(decideAlert('done', ctx, settings()).skipped, 'short turn'); // unknown duration
  assert.strictEqual(decideAlert('doneAgents', { ...ctx, turnSeconds: 31 }, settings()).notification, true);
  assert.strictEqual(decideAlert('permission', { ...ctx, focused: true }, settings()).skipped, 'window focused');
  assert.strictEqual(decideAlert('permission', { ...ctx, focused: true }, settings({ skipWhenFocused: false })).notification, true);
  // Focused but away from the keyboard for long enough: alert anyway
  const away = { ...ctx, focused: true, idleSeconds: 600 };
  assert.strictEqual(decideAlert('permission', away, settings({ focusedIdleMinutes: 5 })).notification, true);
  assert.strictEqual(decideAlert('permission', { ...away, idleSeconds: 60 }, settings({ focusedIdleMinutes: 5 })).skipped, 'window focused');
  assert.strictEqual(decideAlert('permission', away, settings({ focusedIdleMinutes: 0 })).skipped, 'window focused');
  assert.strictEqual(decideAlert('permission', { ...ctx, hour: 23 }, settings({ quietFrom: 22, quietTo: 8 })).skipped, 'quiet hours');
  assert.strictEqual(decideAlert('permission', { ...ctx, lastGiven: 95_000 }, settings()).skipped, 'repeated');
  assert.strictEqual(decideAlert('permission', { ...ctx, lastGiven: 50_000 }, settings()).notification, true);
});

test('quiet hours across midnight and same-day ranges', () => {
  assert.ok(inQuietHours(23, 22, 8));
  assert.ok(inQuietHours(3, 22, 8));
  assert.ok(!inQuietHours(12, 22, 8));
  assert.ok(inQuietHours(13, 12, 14));
  assert.ok(!inQuietHours(14, 12, 14));
  assert.ok(!inQuietHours(5, null, 8));
});

test('messages: built-in, French, custom with placeholders', () => {
  assert.strictEqual(message('done', 'en', 'My Project', 0), 'My Project is done.');
  assert.strictEqual(message('permission', 'fr', 'My Project', 0), 'My Project attend votre permission.');
  assert.strictEqual(message('doneAgents', 'fr', 'Musicae', 2, { doneAgents: '{project}: {count} agents' }), 'Musicae: 2 agents');
  assert.strictEqual(message('done', 'en', "Price$$ $& $'", 0), "Price$$ $& $' is done.");
});

test('twelve built-in languages, each with every message and the project name', () => {
  assert.strictEqual(LANGUAGES.length, 12);
  const keys = Object.keys(MESSAGES.en).sort();
  for (const lang of LANGUAGES) {
    assert.deepStrictEqual(Object.keys(MESSAGES[lang]).sort(), keys, lang);
    for (const text of Object.values(MESSAGES[lang])) {
      assert.ok(text.includes('{project}'), `${lang}: ${text}`);
    }
  }
  const all = allMessages('permission', 'Capy', 0, {});
  assert.strictEqual(all.es, 'Capy necesita tu permiso.');
  assert.strictEqual(allMessages('done', 'Capy', 0, { done: '{project} ok' }).zh, 'Capy ok');
});

test('project name from a window.title template', () => {
  assert.strictEqual(nameFromTitle('Musicae${claudeCodeStatus}'), 'Musicae');
  assert.strictEqual(nameFromTitle('${claudeCodeStatus}Musicae'), 'Musicae');
  assert.strictEqual(nameFromTitle('Musicae - ${activeEditorShort}${separator}${rootName}${claudeCodeStatus}'), 'Musicae');
  assert.strictEqual(nameFromTitle('${activeEditorShort} | My Project'), 'My Project');
  assert.strictEqual(nameFromTitle('${dirty}${activeEditorShort}${separator}${rootName}${claudeCodeStatus}'), undefined);
  assert.strictEqual(nameFromTitle(''), undefined);
  assert.strictEqual(nameFromTitle(undefined), undefined);
});

test('language tags map to built-in languages', () => {
  assert.strictEqual(languageOf('pt-br'), 'pt');
  assert.strictEqual(languageOf('zh-CN'), 'zh');
  assert.strictEqual(languageOf('fr-FR'), 'fr');
  assert.strictEqual(languageOf('in-ID'), 'id');
  assert.strictEqual(languageOf('de-AT'), 'de');
  assert.strictEqual(languageOf('ja'), 'ja');
  assert.strictEqual(languageOf('it'), undefined);
  assert.strictEqual(languageOf(''), undefined);
});

test('Windows speech script has no PowerShell syntax error', () => {
  if (process.platform !== 'win32') {
    console.log('       (skipped: Windows only)');
    return;
  }
  const r = spawnSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', '$e = $null; $null = [System.Management.Automation.Language.Parser]::ParseInput($env:SA_SCRIPT, [ref]$null, [ref]$e); $e.Count'],
    { env: { ...process.env, SA_SCRIPT: WINDOWS_SCRIPT }, encoding: 'utf8' },
  );
  assert.strictEqual(r.stdout.trim(), '0', r.stdout + r.stderr);
});

console.log('notifications');

test('toast XML is escaped and opens the project folder', () => {
  const xml = toastXml({
    title: 'Claude Code',
    body: 'R&D <test> "ok"',
    folder: 'C:\\Users\\henri\\Documents\\Projets\\My Project',
    uriScheme: 'vscode',
    sound: false,
    windowsAppId: '',
  });
  assert.ok(xml.includes('R&amp;D &lt;test&gt; &quot;ok&quot;'));
  assert.ok(xml.includes('launch="vscode://file/C:/Users/henri/Documents/Projets/My%20Project"'));
  assert.ok(xml.includes('<audio silent="true"/>'));
  assert.strictEqual(escapeXml("a'b"), 'a&apos;b');
  assert.strictEqual(escapeXml('a\u0001b\tc'), 'ab\tc');
  assert.strictEqual(escapeMarkup('R&D <b>'), 'R&amp;D &lt;b&gt;');
});

test('folder URI on macOS/Linux paths and stable tags', () => {
  assert.strictEqual(folderUri('cursor', '/home/h/My App'), 'cursor://file/home/h/My%20App');
  assert.strictEqual(folderUri('vscode', 'C:\\Dev\\C#\\app?1'), 'vscode://file/C:/Dev/C%23/app%3F1');
  assert.strictEqual(toastTag('C:\\A'), toastTag('c:\\a'));
  assert.strictEqual(toastTag('C:\\A').length, 16);
});

console.log(`\n${passed} passed${process.exitCode ? ', some FAILED' : ''}`);

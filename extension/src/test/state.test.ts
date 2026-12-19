/* Plain Node tests (no VS Code needed): node out/test/state.test.js */
import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { AlertSettings, decideAlert, inQuietHours, message } from '../alerts';
import { isInside, parsePayload } from '../events';
import { escapeXml, folderUri, toastTag, toastXml } from '../notify';
import type { EventKind } from '../hooks';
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
    t += 1000;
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
  assert.deepStrictEqual(combine([a, b]), { state: 'agents', agents: 3 });
  b.state = 'attention';
  assert.strictEqual(combine([a, b]).state, 'attention');
  assert.deepStrictEqual(combine([]), { state: 'idle', agents: 0 });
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
  assert.strictEqual(p.payload, undefined);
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
  assert.strictEqual(after.hooks.PostToolUse.length, 2); // ruff + ours
  assert.strictEqual(after.hooks.Stop.length, 1);
  assert.ok(fs.existsSync(file + '.status-alerts-backup'));
  assert.strictEqual(inst.hookStatus().installed, true);

  inst.uninstallHooks();
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(file, 'utf8')), original);
  assert.strictEqual(inst.hookStatus().installed, false);

  after.enabledPlugins['status-alerts@your-github-user'] = true;
  fs.writeFileSync(file, JSON.stringify(after));
  assert.strictEqual(inst.hookStatus().pluginEnabled, true);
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
  assert.strictEqual(message('done', 'en', 'Capy Planet', 0), 'Capy Planet is done.');
  assert.strictEqual(message('permission', 'fr', 'Capy Planet', 0), 'Capy Planet attend ta permission.');
  assert.strictEqual(message('doneAgents', 'fr', 'Musicae', 2, { doneAgents: '{project}: {count} agents' }), 'Musicae: 2 agents');
});

console.log('notifications');

test('toast XML is escaped and opens the project folder', () => {
  const xml = toastXml({
    title: 'Claude Code',
    body: 'R&D <test> "ok"',
    folder: 'C:\\Users\\henri\\Documents\\Projets\\Capy Planet',
    uriScheme: 'vscode',
    sound: false,
    windowsAppId: '',
  });
  assert.ok(xml.includes('R&amp;D &lt;test&gt; &quot;ok&quot;'));
  assert.ok(xml.includes('launch="vscode://file/C:/Users/henri/Documents/Projets/Capy%20Planet"'));
  assert.ok(xml.includes('<audio silent="true"/>'));
  assert.strictEqual(escapeXml("a'b"), 'a&apos;b');
});

test('folder URI on macOS/Linux paths and stable tags', () => {
  assert.strictEqual(folderUri('cursor', '/home/h/My App'), 'cursor://file/home/h/My%20App');
  assert.strictEqual(toastTag('C:\\A'), toastTag('c:\\a'));
  assert.strictEqual(toastTag('C:\\A').length, 16);
});

console.log(`\n${passed} passed${process.exitCode ? ', some FAILED' : ''}`);

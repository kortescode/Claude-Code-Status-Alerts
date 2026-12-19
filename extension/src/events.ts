/**
 * Reads the event files written by the Claude Code hooks.
 *
 * ~/.claude/status-alerts/
 *   windows/<pid>-<id>   one file per open VS Code window; hooks write nothing when empty
 *   events/<time>-<pid>-<kind>.json
 *
 * Each window takes only the events whose cwd is inside one of its folders. A file is claimed
 * by renaming it, so two windows never process the same event. Unclaimed events are deleted
 * after a few minutes.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type { EventKind } from './hooks';

export interface HookEvent {
  kind: EventKind;
  sessionId: string;
  cwd: string;
  payload: unknown;
  time: number;
}

const KINDS = new Set<string>([
  'session-start',
  'prompt',
  'permission',
  'question',
  'resume',
  'stop',
  'interrupt',
  'failure-ratelimit',
  'failure-auth',
  'failure-billing',
  'failure-error',
  'subidle',
  'session-end',
]);

const NAME_RE = /^\d+-\d+-([a-z-]+)\.json$/;
const UNCLAIMED_MAX_AGE_MS = 3 * 60 * 1000;

export function pulseRoot(): string {
  const configDir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  return path.join(configDir, 'status-alerts');
}

/** Reads session_id and cwd, even from a payload cut short by the hook's size limit. */
export function parsePayload(text: string): { payload: unknown; sessionId: string; cwd: string } {
  try {
    const payload = JSON.parse(text) as { session_id?: unknown; cwd?: unknown };
    return { payload, sessionId: String(payload.session_id ?? ''), cwd: String(payload.cwd ?? '') };
  } catch {
    const field = (name: string): string => {
      const m = new RegExp(`"${name}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"`).exec(text);
      if (!m) {
        return '';
      }
      try {
        return JSON.parse(`"${m[1]}"`) as string;
      } catch {
        return m[1];
      }
    };
    return { payload: undefined, sessionId: field('session_id'), cwd: field('cwd') };
  }
}

/** Normalises a path for comparison (case-insensitive on Windows and macOS). */
export function normalisePath(p: string): string {
  let n = path.resolve(p.replace(/^\/([a-zA-Z])\//, '$1:/')); // Git Bash style /c/Users -> c:/Users
  if (process.platform === 'win32' || process.platform === 'darwin') {
    n = n.toLowerCase();
  }
  return n.replace(/[\\/]+$/, '');
}

export function isInside(child: string, parent: string): boolean {
  const c = normalisePath(child);
  const p = normalisePath(parent);
  return c === p || c.startsWith(p + path.sep);
}

export class EventWatcher {
  private readonly eventsDir: string;
  private readonly windowsDir: string;
  private readonly windowFile: string;
  private watcher: fs.FSWatcher | undefined;
  private timers: NodeJS.Timeout[] = [];
  private scanning = false;
  private rescan = false;

  constructor(
    private readonly accept: (cwd: string) => boolean,
    private readonly onEvent: (e: HookEvent) => void,
    private readonly log: (msg: string) => void,
  ) {
    const root = pulseRoot();
    this.eventsDir = path.join(root, 'events');
    this.windowsDir = path.join(root, 'windows');
    this.windowFile = path.join(this.windowsDir, `${process.pid}-${Math.random().toString(36).slice(2, 8)}`);
  }

  start(): void {
    fs.mkdirSync(this.eventsDir, { recursive: true });
    fs.mkdirSync(this.windowsDir, { recursive: true });
    this.removeDeadWindows();
    fs.writeFileSync(this.windowFile, String(Date.now()));

    try {
      this.watcher = fs.watch(this.eventsDir, () => this.scheduleScan());
    } catch (e) {
      this.log(`fs.watch unavailable, polling only: ${String(e)}`);
    }
    // Polling as a safety net: fs.watch can miss events on some file systems
    this.timers.push(setInterval(() => this.scheduleScan(), 1500));
    this.timers.push(
      setInterval(() => {
        this.removeDeadWindows();
        // Recreate our window file if something removed it
        if (!fs.existsSync(this.windowFile)) {
          fs.mkdirSync(this.windowsDir, { recursive: true });
          fs.writeFileSync(this.windowFile, String(Date.now()));
        }
      }, 60_000),
    );
    this.scheduleScan();
  }

  dispose(): void {
    this.watcher?.close();
    this.timers.forEach(clearInterval);
    this.timers = [];
    try {
      fs.unlinkSync(this.windowFile);
    } catch {
      /* already gone */
    }
  }

  private scheduleScan(): void {
    if (this.scanning) {
      this.rescan = true;
      return;
    }
    this.scanning = true;
    setTimeout(() => {
      try {
        do {
          this.rescan = false;
          this.scan();
        } while (this.rescan);
      } finally {
        this.scanning = false;
      }
    }, 30);
  }

  private scan(): void {
    let names: string[];
    try {
      names = fs.readdirSync(this.eventsDir);
    } catch {
      return;
    }
    const now = Date.now();
    const files: { name: string; full: string; mtime: number; kind: EventKind }[] = [];
    for (const name of names) {
      const full = path.join(this.eventsDir, name);
      const m = NAME_RE.exec(name);
      if (!m) {
        // Leftovers: temporary files of interrupted hooks, claims of crashed windows
        this.deleteIfOld(full, now);
        continue;
      }
      if (!KINDS.has(m[1])) {
        this.deleteIfOld(full, now);
        continue;
      }
      try {
        files.push({ name, full, mtime: fs.statSync(full).mtimeMs, kind: m[1] as EventKind });
      } catch {
        /* claimed by another window meanwhile */
      }
    }
    // Oldest first; same time: by name (seconds-pid)
    files.sort((a, b) => a.mtime - b.mtime || a.name.localeCompare(b.name));

    for (const f of files) {
      let text: string;
      try {
        text = fs.readFileSync(f.full, 'utf8');
      } catch {
        continue;
      }
      const parsed = parsePayload(text);
      if (!parsed.cwd || !this.accept(parsed.cwd)) {
        this.deleteIfOld(f.full, now);
        continue;
      }
      // Claim the file: only one window succeeds
      const claimed = `${f.full}.${process.pid}.claimed`;
      try {
        fs.renameSync(f.full, claimed);
      } catch {
        continue;
      }
      try {
        fs.unlinkSync(claimed);
      } catch {
        /* ignore */
      }
      try {
        this.onEvent({ kind: f.kind, sessionId: parsed.sessionId, cwd: parsed.cwd, payload: parsed.payload, time: f.mtime });
      } catch (e) {
        this.log(`Error while handling ${f.name}: ${String(e)}`);
      }
    }
  }

  private deleteIfOld(full: string, now: number): void {
    try {
      if (now - fs.statSync(full).mtimeMs > UNCLAIMED_MAX_AGE_MS) {
        fs.unlinkSync(full);
      }
    } catch {
      /* ignore */
    }
  }

  /** Removes window files left by VS Code windows that crashed. */
  private removeDeadWindows(): void {
    let names: string[];
    try {
      names = fs.readdirSync(this.windowsDir);
    } catch {
      return;
    }
    for (const name of names) {
      const pid = Number(name.split('-')[0]);
      if (!pid || pid === process.pid) {
        continue;
      }
      let alive = true;
      try {
        process.kill(pid, 0);
      } catch (e) {
        alive = (e as NodeJS.ErrnoException).code === 'EPERM';
      }
      if (!alive) {
        try {
          fs.unlinkSync(path.join(this.windowsDir, name));
        } catch {
          /* ignore */
        }
      }
    }
  }
}

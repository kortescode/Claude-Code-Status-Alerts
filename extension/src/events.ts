/**
 * Reads the event files written by the Claude Code hooks.
 *
 * ~/.claude/status-alerts/
 *   windows/<pid>-<id>   one file per open VS Code window, holding the time (seconds) it was last
 *                        refreshed; hooks write nothing when no file was refreshed recently
 *   events/<time>-<pid>-<kind>.json
 *
 * Each window takes the events of the sessions it already follows, of the sessions started in one
 * of its folders (read from transcript_path), and the events whose cwd is inside one of its folders:
 * Claude's shell can cd elsewhere (a temporary folder) and cwd follows it. A file is claimed
 * by renaming it, so two windows never process the same event. Unclaimed events are deleted
 * after a few minutes.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { EventKind, WINDOW_TTL_SECONDS } from './hooks';

export interface HookEvent {
  kind: EventKind;
  sessionId: string;
  cwd: string;
  /** Set when the hook fired inside a subagent. */
  agentId: string;
  transcriptPath: string;
  payload: unknown;
  time: number;
}

/** What a window looks at to decide whether an event is its own. */
export interface EventOrigin {
  sessionId: string;
  cwd: string;
  transcriptPath: string;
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
  'launch',
  'session-end',
]);

const NAME_RE = /^(\d+)-(\d+)-([a-z-]+)\.json$/;
const UNCLAIMED_MAX_AGE_MS = 3 * 60 * 1000;
const HEARTBEAT_MS = 60_000;

export function pulseRoot(): string {
  const configDir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  return path.join(configDir, 'status-alerts');
}

export interface ParsedPayload extends EventOrigin {
  payload: unknown;
  agentId: string;
}

/** Reads session_id, cwd, transcript_path and agent_id, even from a payload cut short by the hook's size limit. */
export function parsePayload(text: string): ParsedPayload {
  try {
    const payload = JSON.parse(text) as Record<string, unknown>;
    const str = (name: string): string => (typeof payload[name] === 'string' ? (payload[name] as string) : '');
    return {
      payload,
      sessionId: str('session_id'),
      cwd: str('cwd'),
      transcriptPath: str('transcript_path'),
      agentId: str('agent_id'),
    };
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
    return {
      payload: undefined,
      sessionId: field('session_id'),
      cwd: field('cwd'),
      transcriptPath: field('transcript_path'),
      agentId: field('agent_id'),
    };
  }
}

/**
 * True when the transcript belongs to a session started in this folder. Claude Code keeps transcripts in
 * projects/<folder path with every character other than a letter or digit replaced by "-">/<session>.jsonl.
 */
export function transcriptInFolder(transcriptPath: string, folder: string): boolean {
  const parts = transcriptPath.split(/[\\/]+/);
  if (parts.length < 2 || !folder) {
    return false;
  }
  let dir = parts[parts.length - 2];
  let expected = folder.replace(/[\\/]+$/, '').replace(/[^a-zA-Z0-9]/g, '-');
  if (process.platform === 'win32' || process.platform === 'darwin') {
    dir = dir.toLowerCase();
    expected = expected.toLowerCase();
  }
  return dir === expected;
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
  private disposed = false;

  constructor(
    private readonly accept: (origin: EventOrigin) => boolean,
    private readonly onEvent: (e: HookEvent) => void,
    private readonly log: (msg: string) => void,
  ) {
    const root = pulseRoot();
    this.eventsDir = path.join(root, 'events');
    this.windowsDir = path.join(root, 'windows');
    this.windowFile = path.join(this.windowsDir, `${process.pid}-${Math.random().toString(36).slice(2, 8)}`);
  }

  start(): void {
    fs.mkdirSync(this.eventsDir, { recursive: true, mode: 0o700 });
    fs.mkdirSync(this.windowsDir, { recursive: true, mode: 0o700 });
    this.removeDeadWindows();
    this.heartbeat();

    try {
      this.watcher = fs.watch(this.eventsDir, () => this.scheduleScan());
      // The folder can be deleted or become unreadable: polling below takes over
      this.watcher.on('error', (e) => {
        this.log(`fs.watch stopped, polling only: ${String(e)}`);
        this.watcher?.close();
        this.watcher = undefined;
      });
    } catch (e) {
      this.log(`fs.watch unavailable, polling only: ${String(e)}`);
    }
    // Polling as a safety net: fs.watch can miss events on some file systems
    this.timers.push(setInterval(() => this.scheduleScan(), 1500));
    this.timers.push(
      setInterval(() => {
        this.removeDeadWindows();
        this.heartbeat();
      }, HEARTBEAT_MS),
    );
    this.scheduleScan();
  }

  dispose(): void {
    this.disposed = true;
    this.watcher?.close();
    this.watcher = undefined;
    this.timers.forEach(clearInterval);
    this.timers = [];
    try {
      fs.unlinkSync(this.windowFile);
    } catch {
      /* already gone */
    }
  }

  /** Writes the current time into our window file, which tells the hooks this window is alive. */
  private heartbeat(): void {
    try {
      fs.mkdirSync(this.windowsDir, { recursive: true, mode: 0o700 });
      fs.writeFileSync(this.windowFile, `${Math.floor(Date.now() / 1000)}\n`);
    } catch (e) {
      this.log(`Could not write the window file: ${String(e)}`);
    }
  }

  private scheduleScan(): void {
    if (this.disposed) {
      return;
    }
    if (this.scanning) {
      this.rescan = true;
      return;
    }
    this.scanning = true;
    setTimeout(() => {
      try {
        do {
          this.rescan = false;
          if (!this.disposed) {
            this.scan();
          }
        } while (this.rescan && !this.disposed);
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
    const files: { name: string; full: string; mtime: number; start: number; pid: number; kind: EventKind }[] = [];
    for (const name of names) {
      const full = path.join(this.eventsDir, name);
      const m = NAME_RE.exec(name);
      if (!m) {
        // Leftovers: temporary files of interrupted hooks, claims of crashed windows
        this.deleteIfOld(full, now);
        continue;
      }
      if (!KINDS.has(m[3])) {
        this.deleteIfOld(full, now);
        continue;
      }
      try {
        files.push({ name, full, mtime: fs.statSync(full).mtimeMs, start: Number(m[1]), pid: Number(m[2]), kind: m[3] as EventKind });
      } catch {
        /* claimed by another window meanwhile */
      }
    }
    // Oldest first: by the second the hook started (in the name), then by when it finished writing.
    // Async hooks can finish out of order, so the start time comes first.
    files.sort((a, b) => a.start - b.start || a.mtime - b.mtime || a.pid - b.pid);

    for (const f of files) {
      if (this.disposed) {
        return;
      }
      let text: string;
      try {
        text = fs.readFileSync(f.full, 'utf8');
      } catch {
        continue;
      }
      const parsed = parsePayload(text);
      if (!this.accept(parsed)) {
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
        this.onEvent({
          kind: f.kind,
          sessionId: parsed.sessionId,
          cwd: parsed.cwd,
          agentId: parsed.agentId,
          transcriptPath: parsed.transcriptPath,
          payload: parsed.payload,
          time: f.mtime,
        });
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

  /** Removes window files left by VS Code windows that crashed or were killed. */
  private removeDeadWindows(): void {
    let names: string[];
    try {
      names = fs.readdirSync(this.windowsDir);
    } catch {
      return;
    }
    const now = Date.now();
    for (const name of names) {
      const full = path.join(this.windowsDir, name);
      if (full === this.windowFile) {
        continue;
      }
      const pid = Number(name.split('-')[0]);
      let alive = pid > 0;
      if (alive) {
        try {
          process.kill(pid, 0);
        } catch (e) {
          alive = (e as NodeJS.ErrnoException).code === 'EPERM';
        }
      }
      // A live window refreshes its file every minute; an old file means the process id was reused
      try {
        if (now - fs.statSync(full).mtimeMs > WINDOW_TTL_SECONDS * 2 * 1000) {
          alive = false;
        }
      } catch {
        continue;
      }
      if (!alive) {
        try {
          fs.unlinkSync(full);
        } catch {
          /* ignore */
        }
      }
    }
  }
}

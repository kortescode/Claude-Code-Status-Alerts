/**
 * Session state machine. Pure logic, no VS Code API, so it can be unit tested.
 *
 * States of one Claude Code session:
 *   idle       Claude is not working (background commands may still run, see `tasks`)
 *   working    Claude (the main conversation) is working
 *   agents     Claude finished its turn, N background agents are still running
 *   attention  Claude or an agent waits for you (permission, question)
 *   error      the turn ended on an API error (rate limit, auth, billing...)
 */

import type { EventKind } from './hooks';

export type SessionState = 'idle' | 'working' | 'agents' | 'attention' | 'error';

export interface Session {
  id: string;
  state: SessionState;
  /** Background agents running (meaningful in the "agents" state). */
  agents: number;
  /** Other background tasks (commands, monitors) running at the last end of turn. */
  tasks: number;
  /** State to go back to after "attention": number of agents, 0 meaning "working". */
  prevAgents: number | null;
  /** Claude was idle when the current permission or question arrived (asked by a background task). */
  prevIdle: boolean;
  /** Start of the current turn (ms), used for the "done" announcement. */
  turnStart: number | null;
  lastEvent: number;
}

export type Announcement =
  | 'done'
  | 'doneAgents'
  | 'doneTasks'
  | 'permission'
  | 'question'
  | 'ratelimit'
  | 'auth'
  | 'billing'
  | 'error';

export interface StepResult {
  /** Announcement to make, if any (filtering happens later). */
  announce?: Announcement;
  /** Duration of the turn that just ended, in seconds (for "done"). */
  turnSeconds?: number;
  /** Number for the {count} placeholder when it is not the agent count (background tasks for "doneTasks"). */
  count?: number;
  /** True when the session must be forgotten. */
  ended?: boolean;
}

const FINISHED = new Set([
  'completed',
  'complete',
  'done',
  'finished',
  'failed',
  'error',
  'killed',
  'stopped',
  'cancelled',
  'canceled',
]);

/** Types of the background tasks still running in a Stop / SubagentStop payload. */
function runningTaskTypes(payload: unknown): string[] {
  const tasks = (payload as { background_tasks?: unknown })?.background_tasks;
  if (!Array.isArray(tasks)) {
    return [];
  }
  const types: string[] = [];
  for (const t of tasks) {
    if (!t || typeof t !== 'object') {
      continue;
    }
    const status = String((t as { status?: unknown }).status ?? '').toLowerCase();
    if (!FINISHED.has(status)) {
      types.push(String((t as { type?: unknown }).type ?? ''));
    }
  }
  return types;
}

/** Counts background agents still running in a Stop / SubagentStop payload. */
export function countAgents(payload: unknown, agentTypes: string[]): number {
  return runningTaskTypes(payload).filter((type) => agentTypes.includes(type)).length;
}

/**
 * Counts the other background tasks still running (background commands, monitors...).
 * They are announced at the end of a turn but do not keep the dot on: a dev server can run all day.
 */
export function countOtherTasks(payload: unknown, agentTypes: string[]): number {
  return runningTaskTypes(payload).filter((type) => !agentTypes.includes(type)).length;
}

export function newSession(id: string, now: number): Session {
  return { id, state: 'idle', agents: 0, tasks: 0, prevAgents: null, prevIdle: false, turnStart: null, lastEvent: now };
}

/** Applies one event to a session. Mutates the session and returns what to do next. */
export function step(s: Session, kind: EventKind, payload: unknown, now: number, agentTypes: string[]): StepResult {
  s.lastEvent = now;

  const endTurn = (): number | undefined => {
    if (s.turnStart === null) {
      return undefined;
    }
    const sec = (now - s.turnStart) / 1000;
    s.turnStart = null;
    return sec;
  };

  /** End of a main turn: agents still running, or nothing. Attention stays if an agent waits for you. */
  const afterTurn = (n: number): void => {
    if (s.state === 'attention' && n > 0) {
      s.prevAgents = n;
      return;
    }
    s.prevAgents = null;
    if (n > 0) {
      s.state = 'agents';
      s.agents = n;
    } else {
      s.state = 'idle';
      s.agents = 0;
    }
  };

  switch (kind) {
    case 'session-start':
      s.state = 'idle';
      s.agents = 0;
      s.prevAgents = null;
      s.turnStart = null;
      return {};

    case 'prompt':
      s.state = 'working';
      s.agents = 0;
      s.prevAgents = null;
      if (s.turnStart === null) {
        s.turnStart = now;
      }
      return {};

    case 'permission':
    case 'question':
      if (s.state !== 'attention') {
        s.prevAgents = s.state === 'agents' ? s.agents : 0;
        s.prevIdle = s.state === 'idle';
      }
      s.state = 'attention';
      return { announce: kind };

    case 'resume':
      // After an approved permission the tool ran: back to the state before
      if (s.state === 'attention') {
        const n = s.prevAgents ?? 0;
        const wasIdle = s.prevIdle;
        s.prevAgents = null;
        s.prevIdle = false;
        if (n > 0) {
          s.state = 'agents';
          s.agents = n;
        } else {
          s.state = wasIdle ? 'idle' : 'working';
          s.agents = 0;
        }
      }
      return {};

    case 'stop': {
      const n = countAgents(payload, agentTypes);
      const others = countOtherTasks(payload, agentTypes);
      s.tasks = others;
      afterTurn(n);
      const sec = endTurn();
      if (n > 0) {
        return { announce: 'doneAgents', turnSeconds: sec };
      }
      return others > 0
        ? { announce: 'doneTasks', turnSeconds: sec, count: others }
        : { announce: 'done', turnSeconds: sec };
    }

    case 'interrupt':
      s.tasks = countOtherTasks(payload, agentTypes);
      afterTurn(countAgents(payload, agentTypes));
      endTurn();
      return {};

    case 'failure-ratelimit':
    case 'failure-auth':
    case 'failure-billing':
    case 'failure-error': {
      s.state = 'error';
      s.agents = 0;
      s.prevAgents = null;
      endTurn();
      const map: Record<string, Announcement> = {
        'failure-ratelimit': 'ratelimit',
        'failure-auth': 'auth',
        'failure-billing': 'billing',
        'failure-error': 'error',
      };
      return { announce: map[kind] };
    }

    case 'subidle': {
      // A subagent finished (possibly nested): refresh the count
      const n = countAgents(payload, agentTypes);
      if (Array.isArray((payload as { background_tasks?: unknown })?.background_tasks)) {
        s.tasks = countOtherTasks(payload, agentTypes);
      }
      if (s.state === 'agents') {
        if (n > 0) {
          s.agents = n;
        } else {
          s.state = 'idle';
          s.agents = 0;
        }
      } else if (s.state === 'attention' && (s.prevAgents ?? 0) > 0) {
        if (n > 0) {
          s.prevAgents = n;
        } else {
          // No agent left, so nobody can be waiting any more
          s.state = 'idle';
          s.prevAgents = null;
        }
      }
      return {};
    }

    case 'session-end':
      return { ended: true };
  }
  return {};
}

/** Combined state of several sessions shown in one window: the most urgent wins. */
export interface WindowStatus {
  state: SessionState;
  /** Background agents of the sessions in the "agents" state. */
  agents: number;
  /** Background commands and monitors of all sessions. */
  tasks: number;
}

const PRIORITY: SessionState[] = ['error', 'attention', 'working', 'agents', 'idle'];

export function combine(sessions: Iterable<Session>): WindowStatus {
  let best: SessionState = 'idle';
  let agents = 0;
  let tasks = 0;
  for (const s of sessions) {
    tasks += s.tasks;
    if (PRIORITY.indexOf(s.state) < PRIORITY.indexOf(best)) {
      best = s.state;
    }
    if (s.state === 'agents') {
      agents += s.agents;
    }
  }
  return { state: best, agents, tasks };
}

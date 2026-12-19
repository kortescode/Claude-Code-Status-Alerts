/**
 * Which alerts to give for an announcement, and their text. Pure logic, unit tested.
 */

import type { Announcement } from './state';

export type Category = 'done' | 'permission' | 'question' | 'error';
export type Language = 'en' | 'fr';

/** Announcement -> category used in the "announce" settings. */
export const CATEGORY: Record<Announcement, Category> = {
  done: 'done',
  doneAgents: 'done',
  permission: 'permission',
  question: 'question',
  ratelimit: 'error',
  auth: 'error',
  billing: 'error',
  error: 'error',
};

export const MESSAGES: Record<Language, Record<Announcement, string>> = {
  en: {
    done: '{project} is done.',
    doneAgents: '{project} is done, agents still running.',
    permission: '{project} needs your permission.',
    question: '{project} has a question.',
    ratelimit: '{project}, rate limit reached.',
    auth: '{project}, authentication problem.',
    billing: '{project}, billing problem.',
    error: '{project}, error.',
  },
  fr: {
    done: '{project} a terminé.',
    doneAgents: '{project} a terminé, des agents tournent encore.',
    permission: '{project} attend ta permission.',
    question: '{project} a une question.',
    ratelimit: '{project}, limite atteinte.',
    auth: '{project}, problème de connexion.',
    billing: '{project}, problème de facturation.',
    error: '{project}, erreur.',
  },
};

export function message(
  a: Announcement,
  lang: Language,
  project: string,
  count: number,
  overrides: Record<string, string> = {},
): string {
  const template = overrides[a] || MESSAGES[lang][a];
  // Replacement functions, so a "$" in a project name is kept as written
  return template.replace(/\{project\}/g, () => project).replace(/\{count\}/g, () => String(count));
}

export function inQuietHours(hour: number, from: number | null | undefined, to: number | null | undefined): boolean {
  if (from === null || from === undefined || to === null || to === undefined || from === to) {
    return false;
  }
  return from < to ? hour >= from && hour < to : hour >= from || hour < to;
}

export interface AlertSettings {
  minTurnSeconds: number;
  skipWhenFocused: boolean;
  quietFrom: number | null;
  quietTo: number | null;
  repeatSeconds: number;
  voice: { enabled: boolean; announce: string[] };
  notifications: { enabled: boolean; announce: string[] };
}

export interface AlertContext {
  /** Duration of the turn that ended (for "done"). */
  turnSeconds?: number;
  /** This VS Code window has the focus. */
  focused: boolean;
  hour: number;
  now: number;
  /** When the same announcement was last given for this session (ms), if ever. */
  lastGiven?: number;
}

export interface AlertDecision {
  voice: boolean;
  notification: boolean;
  /** Why nothing is given, for the log. */
  skipped?: string;
}

export function decideAlert(a: Announcement, ctx: AlertContext, s: AlertSettings): AlertDecision {
  const none = (skipped: string): AlertDecision => ({ voice: false, notification: false, skipped });
  const cat = CATEGORY[a];
  const voice = s.voice.enabled && s.voice.announce.includes(cat);
  const notification = s.notifications.enabled && s.notifications.announce.includes(cat);
  if (!voice && !notification) {
    return none('channel off for this event');
  }
  if (cat === 'done' && (ctx.turnSeconds === undefined || ctx.turnSeconds < s.minTurnSeconds)) {
    return none('short turn');
  }
  if (s.skipWhenFocused && ctx.focused) {
    return none('window focused');
  }
  if (inQuietHours(ctx.hour, s.quietFrom, s.quietTo)) {
    return none('quiet hours');
  }
  if (ctx.lastGiven !== undefined && ctx.now - ctx.lastGiven < s.repeatSeconds * 1000) {
    return none('repeated');
  }
  return { voice, notification };
}

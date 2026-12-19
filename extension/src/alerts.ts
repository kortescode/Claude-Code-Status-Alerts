/**
 * Which alerts to give for an announcement, and their text. Pure logic, unit tested.
 */

import type { Announcement } from './state';

export type Category = 'done' | 'permission' | 'question' | 'error';

/** Built-in message languages: the ten most spoken languages (Ethnologue 2025), plus German and Japanese. */
export const LANGUAGES = ['en', 'zh', 'hi', 'es', 'ar', 'fr', 'bn', 'pt', 'ru', 'id', 'de', 'ja'] as const;
export type Language = (typeof LANGUAGES)[number];

/**
 * Built-in language for a language tag such as a VS Code display language ("pt-br", "zh-cn")
 * or a Windows voice culture ("fr-FR"). Undefined when no built-in language matches.
 */
export function languageOf(tag: string): Language | undefined {
  let base = tag.trim().toLowerCase().split(/[-_]/)[0];
  if (base === 'in') {
    base = 'id'; // former code for Indonesian, still used by some systems
  }
  return (LANGUAGES as readonly string[]).includes(base) ? (base as Language) : undefined;
}

/** Announcement -> category used in the "announce" settings. */
export const CATEGORY: Record<Announcement, Category> = {
  done: 'done',
  doneAgents: 'done',
  doneTasks: 'done',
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
    doneTasks: '{project} is done, background tasks still running.',
    permission: '{project} needs your permission.',
    question: '{project} has a question.',
    ratelimit: '{project}, rate limit reached.',
    auth: '{project}, authentication problem.',
    billing: '{project}, billing problem.',
    error: '{project}, error.',
  },
  zh: {
    done: '{project} 已完成。',
    doneAgents: '{project} 已完成，仍有代理在运行。',
    doneTasks: '{project} 已完成，后台任务仍在运行。',
    permission: '{project} 需要您的授权。',
    question: '{project} 有问题要问您。',
    ratelimit: '{project}，已达到使用限制。',
    auth: '{project}，身份验证出现问题。',
    billing: '{project}，账单出现问题。',
    error: '{project}，发生错误。',
  },
  hi: {
    done: '{project}: काम पूरा हो गया।',
    doneAgents: '{project}: काम पूरा हो गया, एजेंट अभी भी चल रहे हैं।',
    doneTasks: '{project}: काम पूरा हो गया, बैकग्राउंड कार्य अभी भी चल रहे हैं।',
    permission: '{project}: आपकी अनुमति चाहिए।',
    question: '{project}: आपके लिए एक प्रश्न है।',
    ratelimit: '{project}: उपयोग सीमा पूरी हो गई।',
    auth: '{project}: लॉगिन में समस्या।',
    billing: '{project}: बिलिंग में समस्या।',
    error: '{project}: त्रुटि।',
  },
  es: {
    done: '{project} ha terminado.',
    doneAgents: '{project} ha terminado, aún hay agentes en marcha.',
    doneTasks: '{project} ha terminado, aún hay tareas en segundo plano.',
    permission: '{project} necesita tu permiso.',
    question: '{project} tiene una pregunta.',
    ratelimit: '{project}, límite de uso alcanzado.',
    auth: '{project}, problema de autenticación.',
    billing: '{project}, problema de facturación.',
    error: '{project}, error.',
  },
  ar: {
    done: '{project}: اكتمل العمل.',
    doneAgents: '{project}: اكتمل العمل، ولا يزال بعض الوكلاء يعملون.',
    doneTasks: '{project}: اكتمل العمل، ولا تزال بعض المهام تعمل في الخلفية.',
    permission: '{project}: بانتظار إذنك.',
    question: '{project}: هناك سؤال لك.',
    ratelimit: '{project}: تم بلوغ حد الاستخدام.',
    auth: '{project}: مشكلة في تسجيل الدخول.',
    billing: '{project}: مشكلة في الفوترة.',
    error: '{project}: حدث خطأ.',
  },
  fr: {
    done: '{project} a terminé.',
    doneAgents: '{project} a terminé, des agents tournent encore.',
    doneTasks: '{project} a terminé, des tâches tournent encore en arrière-plan.',
    permission: '{project} attend votre permission.',
    question: '{project} vous pose une question.',
    ratelimit: '{project}, limite atteinte.',
    auth: '{project}, problème de connexion.',
    billing: '{project}, problème de facturation.',
    error: '{project}, erreur.',
  },
  bn: {
    done: '{project}: কাজ শেষ হয়েছে।',
    doneAgents: '{project}: কাজ শেষ হয়েছে, এজেন্টরা এখনও চলছে।',
    doneTasks: '{project}: কাজ শেষ হয়েছে, ব্যাকগ্রাউন্ডে কাজ এখনও চলছে।',
    permission: '{project}: আপনার অনুমতি প্রয়োজন।',
    question: '{project}: আপনার জন্য একটি প্রশ্ন আছে।',
    ratelimit: '{project}: ব্যবহারের সীমা পূর্ণ হয়েছে।',
    auth: '{project}: লগইনে সমস্যা।',
    billing: '{project}: বিলিংয়ে সমস্যা।',
    error: '{project}: ত্রুটি।',
  },
  pt: {
    done: '{project} terminou.',
    doneAgents: '{project} terminou, ainda há agentes em execução.',
    doneTasks: '{project} terminou, ainda há tarefas em segundo plano.',
    permission: '{project} precisa da sua permissão.',
    question: '{project} tem uma pergunta.',
    ratelimit: '{project}, limite de uso atingido.',
    auth: '{project}, problema de autenticação.',
    billing: '{project}, problema de pagamento.',
    error: '{project}, erro.',
  },
  ru: {
    done: '{project}: готово.',
    doneAgents: '{project}: готово, агенты ещё работают.',
    doneTasks: '{project}: готово, фоновые задачи ещё выполняются.',
    permission: '{project}: нужно ваше разрешение.',
    question: '{project}: есть вопрос к вам.',
    ratelimit: '{project}: достигнут лимит использования.',
    auth: '{project}: ошибка входа.',
    billing: '{project}: проблема с оплатой.',
    error: '{project}: ошибка.',
  },
  id: {
    done: '{project} sudah selesai.',
    doneAgents: '{project} sudah selesai, agen masih berjalan.',
    doneTasks: '{project} sudah selesai, tugas latar belakang masih berjalan.',
    permission: '{project} memerlukan izin Anda.',
    question: '{project} memiliki pertanyaan.',
    ratelimit: '{project}, batas penggunaan tercapai.',
    auth: '{project}, masalah autentikasi.',
    billing: '{project}, masalah tagihan.',
    error: '{project}, terjadi kesalahan.',
  },
  de: {
    done: '{project} ist fertig.',
    doneAgents: '{project} ist fertig, Agenten laufen noch.',
    doneTasks: '{project} ist fertig, Hintergrundaufgaben laufen noch.',
    permission: '{project} braucht Ihre Erlaubnis.',
    question: '{project} hat eine Frage an Sie.',
    ratelimit: '{project}, Nutzungslimit erreicht.',
    auth: '{project}, Problem bei der Anmeldung.',
    billing: '{project}, Problem bei der Abrechnung.',
    error: '{project}, Fehler.',
  },
  ja: {
    done: '{project} が完了しました。',
    doneAgents: '{project} が完了しました。エージェントはまだ実行中です。',
    doneTasks: '{project} が完了しました。バックグラウンドのタスクはまだ実行中です。',
    permission: '{project} が許可を求めています。',
    question: '{project} から質問があります。',
    ratelimit: '{project}：利用上限に達しました。',
    auth: '{project}：認証に問題があります。',
    billing: '{project}：請求に問題があります。',
    error: '{project}：エラーが発生しました。',
  },
};

/** The message in every built-in language, for the voice to pick the one matching its language. */
export function allMessages(
  a: Announcement,
  project: string,
  count: number,
  overrides: Record<string, string> = {},
): Record<Language, string> {
  const out = {} as Record<Language, string>;
  for (const lang of LANGUAGES) {
    out[lang] = message(a, lang, project, count, overrides);
  }
  return out;
}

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

/**
 * Project name written in a window.title template: its literal text, without the
 * ${...} variables and the separators around them. "Musicae${claudeCodeStatus}" gives "Musicae";
 * a template made only of variables gives undefined.
 */
export function nameFromTitle(template: string | undefined): string | undefined {
  if (!template) {
    return undefined;
  }
  const edge = /^[\s\-\u2013\u2014|\u00b7\u2022:,;/]+|[\s\-\u2013\u2014|\u00b7\u2022:,;/]+$/g;
  const name = template
    .replace(/\$\{[^}]*\}/g, ' ')
    .replace(edge, '')
    .replace(/\s{2,}/g, ' ');
  return name || undefined;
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
  /** Alert even in the focused window after this many minutes without using it; 0 for never. */
  focusedIdleMinutes?: number;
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
  /** Seconds since you last used this window (keyboard or mouse). */
  idleSeconds?: number;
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
    const away = !!s.focusedIdleMinutes && (ctx.idleSeconds ?? 0) >= s.focusedIdleMinutes * 60;
    if (!away) {
      return none('window focused');
    }
  }
  if (inQuietHours(ctx.hour, s.quietFrom, s.quietTo)) {
    return none('quiet hours');
  }
  if (ctx.lastGiven !== undefined && ctx.now - ctx.lastGiven < s.repeatSeconds * 1000) {
    return none('repeated');
  }
  return { voice, notification };
}

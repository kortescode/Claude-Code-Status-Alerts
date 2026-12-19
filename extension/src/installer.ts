/**
 * Installs or removes the Claude Code hooks in the user's ~/.claude/settings.json.
 * Only entries containing HOOK_MARKER are touched; everything else is kept as is.
 * Before the first change, the file is copied to settings.json.status-alerts-backup (kept, never overwritten).
 * The new content replaces the file in one step, so Claude Code never reads a half-written settings file.
 * A symlinked settings.json (dotfiles managers) is written through, so the link is kept.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { buildHooks, HOOK_MARKER, HooksConfig } from './hooks';

type Settings = Record<string, unknown> & { hooks?: HooksConfig; enabledPlugins?: Record<string, unknown> };

export const PLUGIN_NAME = 'status-alerts';

export function claudeSettingsPath(): string {
  const configDir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  return path.join(configDir, 'settings.json');
}

function readSettings(file: string): Settings {
  if (!fs.existsSync(file)) {
    return {};
  }
  const text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  if (!text.trim()) {
    return {};
  }
  const parsed = JSON.parse(text) as unknown;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('settings.json does not contain a JSON object');
  }
  return parsed as Settings;
}

function writeSettings(link: string, settings: Settings): void {
  fs.mkdirSync(path.dirname(link), { recursive: true });
  const backup = `${link}.status-alerts-backup`;
  if (fs.existsSync(link) && !fs.existsSync(backup)) {
    fs.copyFileSync(link, backup);
  }
  const file = fs.existsSync(link) ? fs.realpathSync(link) : link;
  const text = JSON.stringify(settings, null, 2) + '\n';
  // One temporary file per process: several windows may update the hooks at the same time
  const tmp = `${file}.status-alerts-${process.pid}.tmp`;
  fs.writeFileSync(tmp, text, 'utf8');
  try {
    fs.renameSync(tmp, file);
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    const code = (e as NodeJS.ErrnoException).code;
    if (code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES') {
      throw e;
    }
    // Some Windows setups refuse to replace a file another program holds open: write in place
    fs.writeFileSync(file, text, 'utf8');
  }
}

function isOurs(command: unknown): boolean {
  return typeof command === 'string' && command.includes(HOOK_MARKER);
}

/** Removes our hook entries, and the groups and events they leave empty. */
function strip(hooks: HooksConfig | undefined): HooksConfig {
  const out: HooksConfig = {};
  for (const [event, groups] of Object.entries(hooks ?? {})) {
    if (!Array.isArray(groups)) {
      out[event] = groups;
      continue;
    }
    const kept = groups
      .map((g) => {
        if (!g || !Array.isArray(g.hooks)) {
          return g; // not a shape we know: keep it untouched
        }
        return { ...g, hooks: g.hooks.filter((h) => !isOurs(h?.command)) };
      })
      .filter((g) => !g || !Array.isArray(g.hooks) || g.hooks.length > 0);
    if (kept.length > 0) {
      out[event] = kept;
    }
  }
  return out;
}

export interface HookStatus {
  installed: boolean;
  /** Our hooks are installed and identical to the ones this version would install. */
  upToDate: boolean;
  pluginEnabled: boolean;
  error?: string;
}

export function hookStatus(): HookStatus {
  try {
    const s = readSettings(claudeSettingsPath());
    const installedKeys = hookKeys(s.hooks, true);
    const expectedKeys = hookKeys(buildHooks(), false);
    const installed = installedKeys.size > 0;
    const upToDate =
      installed && installedKeys.size === expectedKeys.size && [...expectedKeys].every((k) => installedKeys.has(k));
    const pluginEnabled = Object.entries(s.enabledPlugins ?? {}).some(
      ([id, on]) => id.split('@')[0] === PLUGIN_NAME && on === true,
    );
    return { installed, upToDate, pluginEnabled };
  } catch (e) {
    return { installed: false, upToDate: false, pluginEnabled: false, error: String(e) };
  }
}

/** One key per hook entry (event, matcher, definition), to compare installed hooks with ours. */
function hookKeys(hooks: HooksConfig | undefined, oursOnly: boolean): Set<string> {
  const keys = new Set<string>();
  for (const [event, groups] of Object.entries(hooks ?? {})) {
    if (!Array.isArray(groups)) {
      continue;
    }
    for (const g of groups) {
      for (const h of Array.isArray(g?.hooks) ? g.hooks : []) {
        if (!oursOnly || isOurs(h?.command)) {
          keys.add(`${event}|${g.matcher ?? ''}|${JSON.stringify(h)}`);
        }
      }
    }
  }
  return keys;
}

export function installHooks(): void {
  const file = claudeSettingsPath();
  const s = readSettings(file);
  const hooks = strip(s.hooks);
  for (const [event, groups] of Object.entries(buildHooks())) {
    hooks[event] = [...(hooks[event] ?? []), ...groups];
  }
  s.hooks = hooks;
  writeSettings(file, s);
}

export function uninstallHooks(): void {
  const file = claudeSettingsPath();
  const s = readSettings(file);
  const hooks = strip(s.hooks);
  if (Object.keys(hooks).length > 0) {
    s.hooks = hooks;
  } else {
    delete s.hooks;
  }
  writeSettings(file, s);
}

/** On Windows the hooks need Git Bash (the shell Claude Code uses for hooks when available). */
export function gitBashFound(): boolean {
  if (process.platform !== 'win32') {
    return true;
  }
  const candidates = [
    process.env.CLAUDE_CODE_GIT_BASH_PATH,
    process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'Git', 'bin', 'bash.exe'),
    process.env['ProgramFiles(x86)'] && path.join(process.env['ProgramFiles(x86)'] as string, 'Git', 'bin', 'bash.exe'),
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs', 'Git', 'bin', 'bash.exe'),
  ].filter((p): p is string => typeof p === 'string' && p.length > 0);
  return candidates.some((p) => fs.existsSync(p));
}

/**
 * Installs or removes the Claude Code hooks in the user's ~/.claude/settings.json.
 * Only entries containing HOOK_MARKER are touched; everything else is kept as is.
 * A backup of the file is written before every change.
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

function writeSettings(file: string, settings: Settings): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (fs.existsSync(file)) {
    fs.copyFileSync(file, `${file}.status-alerts-backup`);
  }
  fs.writeFileSync(file, JSON.stringify(settings, null, 2) + '\n', 'utf8');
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
      .map((g) => ({ ...g, hooks: (g.hooks ?? []).filter((h) => !isOurs(h.command)) }))
      .filter((g) => g.hooks.length > 0);
    if (kept.length > 0) {
      out[event] = kept;
    }
  }
  return out;
}

export interface HookStatus {
  installed: boolean;
  pluginEnabled: boolean;
  error?: string;
}

export function hookStatus(): HookStatus {
  try {
    const s = readSettings(claudeSettingsPath());
    const installed = Object.values(s.hooks ?? {}).some(
      (groups) => Array.isArray(groups) && groups.some((g) => (g.hooks ?? []).some((h) => isOurs(h.command))),
    );
    const pluginEnabled = Object.entries(s.enabledPlugins ?? {}).some(
      ([id, on]) => id.split('@')[0] === PLUGIN_NAME && on === true,
    );
    return { installed, pluginEnabled };
  } catch (e) {
    return { installed: false, pluginEnabled: false, error: String(e) };
  }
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

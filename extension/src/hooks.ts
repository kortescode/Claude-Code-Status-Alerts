/**
 * Claude Code hook definitions.
 *
 * Each hook writes the event payload to ~/.claude/status-alerts/events/<time>-<pid>-<kind>.json
 * (or $CLAUDE_CONFIG_DIR/status-alerts when that variable is set)
 * and nothing else. All the logic lives in the VS Code extension, which reads those files.
 *
 * The same definitions are used twice:
 *  - by the extension, which can install them into ~/.claude/settings.json;
 *  - by scripts/build-plugin.js, which writes plugin/hooks/hooks.json for the Claude Code plugin.
 *
 * The command is plain POSIX sh. It runs in Git Bash on Windows and in sh on macOS and Linux.
 * Nothing is written when no VS Code window with the extension is open.
 */

/** Text present in every command (current and earlier versions), used to find our hooks in a settings file. */
export const HOOK_MARKER = '/.claude}/status-alerts"';

/** A window file not refreshed for this long belongs to a window that is gone (crash, killed). */
export const WINDOW_TTL_SECONDS = 300;

/** Event kinds understood by the extension (also the last part of each file name). */
export type EventKind =
  | 'session-start'
  | 'prompt'
  | 'permission'
  | 'question'
  | 'resume'
  | 'stop'
  | 'interrupt'
  | 'failure-ratelimit'
  | 'failure-auth'
  | 'failure-billing'
  | 'failure-error'
  | 'subidle'
  | 'launch'
  | 'session-end';

interface HookCommand {
  type: 'command';
  shell: 'bash';
  async?: boolean;
  timeout: number;
  command: string;
}

interface HookGroup {
  matcher?: string;
  hooks: HookCommand[];
}

export type HooksConfig = Record<string, HookGroup[]>;

/**
 * Builds the sh command for one event kind.
 * @param kind  event kind, becomes the file name suffix
 * @param limit maximum number of payload bytes kept (the rest is read and discarded)
 */
export function hookCommand(kind: EventKind, limit: number): string {
  return [
    // Event files hold prompts and tool input: readable by the user only
    'umask 077',
    'd="${CLAUDE_CONFIG_DIR:-$HOME/.claude}/status-alerts"',
    'n=$(date +%s)',
    // Is a VS Code window listening? Each open window writes the time into its file every minute.
    // Shell built-ins only: on Windows, find and sort could resolve to unrelated System32 programs.
    'ok=',
    'for w in "$d"/windows/*; do t=; [ -f "$w" ] && read -r t < "$w"; ' +
      'case "$t" in ""|*[!0-9]*) continue;; esac; ' +
      `if [ "$t" -gt $((n - ${WINDOW_TTL_SECONDS})) ] && [ "$t" -lt $((n + ${WINDOW_TTL_SECONDS})) ]; then ok=1; break; fi; done`,
    // No VS Code window listening: drain stdin and stop
    'if [ -z "$ok" ]; then cat >/dev/null; exit 0; fi',
    'mkdir -p "$d/events"',
    `f="$d/events/$n-$$-${kind}"`,
    // Write to a temporary name, then rename, so the extension never reads half a file
    `head -c ${limit} > "$f.tmp"`,
    'cat >/dev/null',
    'mv "$f.tmp" "$f.json"',
  ].join('; ');
}

const FULL = 262144; // Stop / SubagentStop need background_tasks, which can come after long text (agent launch: its response)
const SMALL = 8192; // Other events only need session_id and cwd

function hook(kind: EventKind, limit: number, async = true): HookCommand {
  const h: HookCommand = { type: 'command', shell: 'bash', timeout: 10, command: hookCommand(kind, limit) };
  if (async) {
    h.async = true;
  }
  return h;
}

/** Hook configuration, in the shape used by settings.json and plugin hooks.json. */
export function buildHooks(): HooksConfig {
  return {
    SessionStart: [{ hooks: [hook('session-start', SMALL)] }],
    UserPromptSubmit: [{ hooks: [hook('prompt', SMALL)] }],
    Notification: [
      { matcher: 'permission_prompt', hooks: [hook('permission', SMALL)] },
      { matcher: 'elicitation_dialog|elicitation_url_dialog|agent_needs_input', hooks: [hook('question', SMALL)] },
    ],
    PreToolUse: [{ matcher: 'AskUserQuestion', hooks: [hook('question', SMALL)] }],
    PostToolUse: [
      { hooks: [hook('resume', SMALL)] },
      // A background agent was launched: counted at once, without waiting for the end of the turn.
      // The tool response (status "async_launched") comes after the agent's prompt, hence the full size.
      { matcher: '^(Agent|Task)$', hooks: [hook('launch', FULL)] },
    ],
    Stop: [{ hooks: [hook('stop', FULL)] }],
    Interrupt: [{ hooks: [hook('interrupt', FULL)] }],
    StopFailure: [
      { matcher: 'rate_limit', hooks: [hook('failure-ratelimit', SMALL)] },
      { matcher: 'authentication_failed|oauth_org_not_allowed|cloud_credential_error', hooks: [hook('failure-auth', SMALL)] },
      { matcher: 'billing_error|account_on_hold', hooks: [hook('failure-billing', SMALL)] },
      {
        matcher: 'invalid_request|model_not_found|server_error|max_output_tokens|unknown',
        hooks: [hook('failure-error', SMALL)],
      },
    ],
    SubagentStop: [{ hooks: [hook('subidle', FULL)] }],
    // Synchronous: an async hook can be cut short when Claude Code exits
    SessionEnd: [{ hooks: [hook('session-end', SMALL, false)] }],
  };
}

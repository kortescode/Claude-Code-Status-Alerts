/**
 * Desktop notifications using each OS's own notification centre.
 *  - Windows: native toast, shown under VS Code's name and icon. Clicking it brings back the VS Code window of the project.
 *             A new toast for the same project replaces the previous one.
 *  - macOS:   Notification Centre (osascript)
 *  - Linux:   notify-send
 */

import { spawn } from 'child_process';
import * as crypto from 'crypto';

export interface NotifyRequest {
  title: string;
  body: string;
  /** Folder of the project: clicking the notification opens/focuses it (Windows). */
  folder: string;
  /** VS Code URI scheme: vscode, vscode-insiders, cursor... */
  uriScheme: string;
  /** Play the system notification sound. */
  sound: boolean;
  /** Windows only: AppUserModelID the toast is shown under, from the settings. Empty = the editor's own. */
  windowsAppId: string;
  /** Windows only: the editor's AppUserModelID, used when it is registered (installed VS Code). */
  editorAppId?: string;
}

/** AppUserModelIDs that VS Code's Windows installers register, by vscode.env.appName. */
export const EDITOR_APP_IDS: Record<string, string> = {
  'Visual Studio Code': 'Microsoft.VisualStudioCode',
  'Visual Studio Code - Insiders': 'Microsoft.VisualStudioCodeInsiders',
};

/** Windows PowerShell's AppUserModelID: always registered, so toasts always show. */
export const POWERSHELL_APP_ID = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe';

export function escapeXml(s: string): string {
  return s
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '') // not allowed in XML: the toast would fail
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

/** vscode://file/C:/path/to/folder, which opens the folder or focuses the window that has it. */
export function folderUri(scheme: string, folder: string): string {
  const p = folder.replace(/\\/g, '/');
  const segments = (p.startsWith('/') ? p.slice(1) : p).split('/');
  // Each segment is encoded, so # and ? in folder names stay part of the path; a drive letter stays as is
  const encoded = segments.map((seg, i) => (i === 0 && /^[a-zA-Z]:$/.test(seg) ? seg : encodeURIComponent(seg)));
  return `${scheme}://file/${encoded.join('/')}`;
}

/** notify-send reads the body as markup: escape it so names like "R&D" show as written. */
export function escapeMarkup(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Short stable tag per project, so a new toast replaces the previous one. */
export function toastTag(folder: string): string {
  return crypto.createHash('sha1').update(folder.toLowerCase()).digest('hex').slice(0, 16);
}

export function toastXml(r: NotifyRequest): string {
  const launch = escapeXml(folderUri(r.uriScheme, r.folder));
  return (
    `<toast activationType="protocol" launch="${launch}">` +
    '<visual><binding template="ToastGeneric">' +
    `<text>${escapeXml(r.title)}</text><text>${escapeXml(r.body)}</text>` +
    '</binding></visual>' +
    (r.sound ? '' : '<audio silent="true"/>') +
    '</toast>'
  );
}

const WINDOWS_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
try {
  $null = [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
  $null = [Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime]
  $xml = New-Object Windows.Data.Xml.Dom.XmlDocument
  $xml.LoadXml($env:STATUS_ALERTS_TOAST_XML)
  $toast = New-Object Windows.UI.Notifications.ToastNotification $xml
  $toast.Tag = $env:STATUS_ALERTS_TOAST_TAG
  $toast.Group = 'status-alerts'
  $appId = $env:STATUS_ALERTS_APP_ID
  # Show the toast under the editor's name and icon when Windows knows it (not for portable installs)
  $editor = $env:STATUS_ALERTS_EDITOR_APP_ID
  if ($editor) {
    try { if (Get-StartApps | Where-Object { $_.AppID -eq $editor }) { $appId = $editor } } catch { }
  }
  [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($appId).Show($toast)
} catch { exit 1 }
`;

function run(cmd: string, args: string[], env?: NodeJS.ProcessEnv): Promise<number> {
  return new Promise((resolve) => {
    try {
      const p = spawn(cmd, args, { env: env ?? process.env, windowsHide: true, stdio: 'ignore' });
      p.on('error', () => resolve(-1));
      p.on('close', (code) => resolve(code ?? -1));
    } catch {
      resolve(-1);
    }
  });
}

export async function notify(r: NotifyRequest): Promise<boolean> {
  if (process.platform === 'win32') {
    const env = {
      ...process.env,
      STATUS_ALERTS_TOAST_XML: toastXml(r),
      STATUS_ALERTS_TOAST_TAG: toastTag(r.folder),
      STATUS_ALERTS_APP_ID: r.windowsAppId || POWERSHELL_APP_ID,
      // An app id set in the settings wins; otherwise try the editor's
      STATUS_ALERTS_EDITOR_APP_ID: r.windowsAppId ? '' : (r.editorAppId ?? ''),
    };
    const encoded = Buffer.from(WINDOWS_SCRIPT, 'utf16le').toString('base64');
    return (await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], env)) === 0;
  }
  if (process.platform === 'darwin') {
    const script = [
      'on run argv',
      r.sound
        ? 'display notification (item 2 of argv) with title (item 1 of argv) sound name "Glass"'
        : 'display notification (item 2 of argv) with title (item 1 of argv)',
      'end run',
    ];
    const args = script.flatMap((line) => ['-e', line]);
    // '--' ends option parsing, so a title or text starting with '-' is never read as an option
    return (await run('osascript', [...args, '--', r.title, r.body])) === 0;
  }
  // Linux: replace the previous notification of the same project where the server supports it
  const hint = `string:x-canonical-private-synchronous:status-alerts-${toastTag(r.folder)}`;
  return (await run('notify-send', ['-a', 'Status & Alerts', '-h', hint, '--', r.title, escapeMarkup(r.body)])) === 0;
}

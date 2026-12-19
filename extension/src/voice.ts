/**
 * Spoken announcements using the speech engine built into each OS.
 *  - Windows: modern Windows voices (the voice chosen in Settings > Time & language > Speech),
 *             falling back to the classic SAPI engine. A system-wide lock avoids overlapping voices.
 *  - macOS:   `say` (and `afplay` for the chime)
 *  - Linux:   `spd-say`, falling back to `espeak`
 */

import { spawn } from 'child_process';
import * as fs from 'fs';
import { Language, languageOf } from './alerts';

export interface SpeakRequest {
  /** The message in every built-in language. */
  texts: Record<Language, string>;
  /**
   * 'auto' follows the voice language on Windows and the VS Code language elsewhere.
   * A fixed language also picks a voice of that language when no voice name is set.
   */
  language: 'auto' | Language;
  /** VS Code display language, used by 'auto' on macOS and Linux. */
  uiLanguage: string;
  /** Voice name or part of it; empty = system default voice. */
  voiceName: string;
  /** 1 = normal speed (0.5 to 2). */
  rate: number;
  /** 0 to 100. */
  volume: number;
  chime: boolean;
  isError: boolean;
}

/** Exported for the syntax check in the tests. */
export const WINDOWS_SCRIPT = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
$texts = $env:STATUS_ALERTS_TEXTS | ConvertFrom-Json
$lang = $env:STATUS_ALERTS_LANG; $voiceName = $env:STATUS_ALERTS_VOICE
# Message for a voice culture such as fr-FR: the fixed language, else the voice's, else English
function Get-AlertText($culture) {
  $code = $lang
  if ($code -eq 'auto') {
    $code = ([string]$culture -split '-')[0].ToLower()
    if ($code -eq 'in') { $code = 'id' }
  }
  $t = $texts.$code
  if (-not $t) { $t = $texts.en }
  return $t
}
$rate = [double]$env:STATUS_ALERTS_RATE; $vol = [double]$env:STATUS_ALERTS_VOLUME
$chime = $env:STATUS_ALERTS_CHIME -eq '1'; $isErr = $env:STATUS_ALERTS_ERROR -eq '1'

$mutex = New-Object System.Threading.Mutex($false, 'Local\StatusAlertsSpeak')
$owned = $false
try { $owned = $mutex.WaitOne(30000) } catch { $owned = $true }
try {
  if ($chime) {
    if ($isErr) { [System.Media.SystemSounds]::Hand.Play() } else { [System.Media.SystemSounds]::Asterisk.Play() }
    Start-Sleep -Milliseconds 400
  }
  $spoken = $false
  try {
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    $null = [Windows.Media.SpeechSynthesis.SpeechSynthesizer, Windows.Media.SpeechSynthesis, ContentType = WindowsRuntime]
    $voice = $null
    if ($voiceName) { $voice = [Windows.Media.SpeechSynthesis.SpeechSynthesizer]::AllVoices | Where-Object { $_.DisplayName -like "*$voiceName*" } | Select-Object -First 1 }
    if (-not $voice -and $lang -ne 'auto') { $voice = [Windows.Media.SpeechSynthesis.SpeechSynthesizer]::AllVoices | Where-Object { $_.Language -like "$lang*" } | Select-Object -First 1 }
    if (-not $voice) { $voice = [Windows.Media.SpeechSynthesis.SpeechSynthesizer]::DefaultVoice }
    if ($voice) {
      $text = Get-AlertText $voice.Language
      $ws = New-Object Windows.Media.SpeechSynthesis.SpeechSynthesizer
      $ws.Voice = $voice
      try {
        $ws.Options.SpeakingRate = [Math]::Max(0.5, [Math]::Min(3.0, $rate))
        $ws.Options.AudioVolume = [Math]::Max(0.0, [Math]::Min(1.0, $vol / 100.0))
      } catch {}
      $asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
        $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation` + '`' + String.raw`1'
      })[0].MakeGenericMethod([Windows.Media.SpeechSynthesis.SpeechSynthesisStream])
      $task = $asTask.Invoke($null, @($ws.SynthesizeTextToStreamAsync($text)))
      [void]$task.Wait(15000)
      $netStream = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($task.Result)
      $mem = New-Object System.IO.MemoryStream
      $netStream.CopyTo($mem)
      $mem.Position = 0
      (New-Object System.Media.SoundPlayer $mem).PlaySync()
      $spoken = $true
    }
  } catch { $spoken = $false }

  if (-not $spoken) {
    Add-Type -AssemblyName System.Speech
    $synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
    $v = $null
    if ($voiceName) { $v = $synth.GetInstalledVoices() | Where-Object { $_.Enabled -and $_.VoiceInfo.Name -like "*$voiceName*" } | Select-Object -First 1 }
    if (-not $v -and $lang -ne 'auto') { $v = $synth.GetInstalledVoices() | Where-Object { $_.Enabled -and $_.VoiceInfo.Culture.Name -like "$lang*" } | Select-Object -First 1 }
    if ($v) { $synth.SelectVoice($v.VoiceInfo.Name) }
    $text = Get-AlertText $synth.Voice.Culture.Name
    $synth.Rate = [int][Math]::Max(-10, [Math]::Min(10, [Math]::Round(($rate - 1) * 10)))
    $synth.Volume = [int][Math]::Max(0, [Math]::Min(100, $vol))
    $synth.Speak($text)
    $synth.Dispose()
  }
}
finally {
  if ($owned) { try { $mutex.ReleaseMutex() } catch {} }
  $mutex.Dispose()
}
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

/** Language spoken on macOS and Linux: the fixed language, else the VS Code language, else English. */
function spokenLanguage(r: SpeakRequest): Language {
  return r.language === 'auto' ? (languageOf(r.uiLanguage) ?? 'en') : r.language;
}

function pickText(r: SpeakRequest): string {
  return r.texts[spokenLanguage(r)] ?? r.texts.en;
}

async function speakWindows(r: SpeakRequest): Promise<void> {
  const encoded = Buffer.from(WINDOWS_SCRIPT, 'utf16le').toString('base64');
  const env = {
    ...process.env,
    STATUS_ALERTS_TEXTS: JSON.stringify(r.texts),
    STATUS_ALERTS_LANG: r.language,
    STATUS_ALERTS_VOICE: r.voiceName,
    STATUS_ALERTS_RATE: String(r.rate),
    STATUS_ALERTS_VOLUME: String(r.volume),
    STATUS_ALERTS_CHIME: r.chime ? '1' : '0',
    STATUS_ALERTS_ERROR: r.isError ? '1' : '0',
  };
  await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], env);
}

async function speakMac(r: SpeakRequest): Promise<void> {
  if (r.chime) {
    await run('afplay', [r.isError ? '/System/Library/Sounds/Basso.aiff' : '/System/Library/Sounds/Glass.aiff']);
  }
  const args: string[] = [];
  if (r.voiceName) {
    args.push('-v', r.voiceName);
  }
  args.push('-r', String(Math.round(175 * r.rate)));
  // say has no volume flag: use its embedded volume command
  const volume = Math.max(0, Math.min(1, r.volume / 100)).toFixed(2);
  args.push(`[[volm ${volume}]] ${pickText(r)}`);
  await run('say', args);
}

async function speakLinux(r: SpeakRequest): Promise<void> {
  if (r.chime) {
    const sound = r.isError
      ? '/usr/share/sounds/freedesktop/stereo/dialog-warning.oga'
      : '/usr/share/sounds/freedesktop/stereo/complete.oga';
    if (fs.existsSync(sound)) {
      await run('paplay', [sound]);
    }
  }
  const text = pickText(r);
  const rate = Math.max(-100, Math.min(100, Math.round((r.rate - 1) * 100)));
  const volume = Math.max(-100, Math.min(100, Math.round(r.volume * 2 - 100)));
  const lang = spokenLanguage(r);
  const spdArgs = ['-w', '-r', String(rate), '-i', String(volume), '-l', lang];
  if (r.voiceName) {
    spdArgs.push('-y', r.voiceName);
  }
  // '--' ends option parsing, so a text starting with '-' is never read as an option
  const code = await run('spd-say', [...spdArgs, '--', text]);
  if (code !== 0) {
    const espeakArgs = ['-s', String(Math.round(175 * r.rate)), '-a', String(Math.round(r.volume * 2))];
    // Without a voice name, use the voice of the language (espeak names Mandarin "cmn")
    espeakArgs.push('-v', r.voiceName || (lang === 'zh' ? 'cmn' : lang));
    await run('espeak', [...espeakArgs, '--', text]);
  }
}

let queue: Promise<void> = Promise.resolve();

/** Speaks a message. Announcements from this window are queued, never overlapped. */
export function speak(r: SpeakRequest): Promise<void> {
  const task = async (): Promise<void> => {
    if (process.platform === 'win32') {
      await speakWindows(r);
    } else if (process.platform === 'darwin') {
      await speakMac(r);
    } else {
      await speakLinux(r);
    }
  };
  queue = queue.then(task, task);
  return queue;
}

/**
 * 截屏、键鼠注入与窗口聚焦（Windows）。
 *
 * 用 PowerShell + .NET 实现，不依赖第三方二进制：
 *   - 截屏：System.Drawing.Graphics.CopyFromScreen
 *   - 键鼠：user32 SendInput（通过 Add-Type 内联 C#）
 *   - 窗口：Get-Process + WScript.Shell.AppActivate
 *
 * 只做「像人手一样操作」，**不读游戏内存、不改游戏数据**。
 * @module dsh-game-hand/lib/native
 */

import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)

const POWERSHELL = existsSync('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe')
  ? 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'
  : 'powershell.exe'

/** Shared C# helper for input injection. */
const INPUT_CS = `
using System;
using System.Runtime.InteropServices;
public class GH {
  [StructLayout(LayoutKind.Sequential)] public struct MOUSEINPUT { public int dx, dy; public uint mouseData, dwFlags, time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Sequential)] public struct KEYBDINPUT { public ushort wVk, wScan; public uint dwFlags, time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Explicit)] public struct INPUTUNION { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
  [StructLayout(LayoutKind.Sequential)] public struct INPUT { public uint type; public INPUTUNION u; }
  [DllImport("user32.dll", SetLastError=true)] public static extern uint SendInput(uint n, INPUT[] inputs, int size);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  public static void Key(ushort vk, bool up) {
    INPUT inp = new INPUT();
    inp.type = 1;
    inp.u.ki.wVk = vk;
    inp.u.ki.dwFlags = up ? 0x0002u : 0u;
    INPUT[] arr = new INPUT[] { inp };
    SendInput(1, arr, Marshal.SizeOf(typeof(INPUT)));
  }
  public static void Mouse(uint flags, int data) {
    INPUT inp = new INPUT();
    inp.type = 0;
    inp.u.mi.dwFlags = flags;
    inp.u.mi.mouseData = (uint)data;
    INPUT[] arr = new INPUT[] { inp };
    SendInput(1, arr, Marshal.SizeOf(typeof(INPUT)));
  }
  public static void Click(int right) {
    Mouse(right == 1 ? 0x0008u : 0x0002u, 0);
    Mouse(right == 1 ? 0x0010u : 0x0004u, 0);
  }
  public static void Wheel(int delta) {
    Mouse(0x0800u, delta);
  }
  public static void Drag(int x1, int y1, int x2, int y2, int right) {
    SetCursorPos(x1, y1);
    Mouse(right == 1 ? 0x0008u : 0x0002u, 0);
    SetCursorPos(x2, y2);
    Mouse(right == 1 ? 0x0010u : 0x0004u, 0);
  }
}
`

/**
 * Capture the whole virtual screen to a PNG file.
 * @param {object} deps - dependencies.
 * @param {string} deps.outFile - output png.
 * @param {AbortSignal} [deps.signal] - abort.
 * @returns {Promise<{ path: string, width: number, height: number }>} capture info.
 */
export async function captureScreen({ outFile, signal }) {
  await mkdir(join(outFile, '..'), { recursive: true }).catch(() => {})
  const script = [
    'Add-Type -AssemblyName System.Windows.Forms,System.Drawing',
    '$b=[System.Windows.Forms.SystemInformation]::VirtualScreen',
    '$bmp=New-Object System.Drawing.Bitmap($b.Width,$b.Height)',
    '$g=[System.Drawing.Graphics]::FromImage($bmp)',
    '$g.CopyFromScreen($b.Left,$b.Top,0,0,$bmp.Size)',
    `$bmp.Save('${outFile.replace(/'/g, "''")}',[System.Drawing.Imaging.ImageFormat]::Png)`,
    '$g.Dispose();$bmp.Dispose()',
    'Write-Output ("{0}x{1}" -f $b.Width,$b.Height)',
  ].join(';')
  const { stdout } = await run(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', script], {
    signal,
    windowsHide: true,
    maxBuffer: 1024 * 1024,
  })
  const [width, height] = String(stdout).trim().split('x').map(Number)
  return { path: outFile, width: width || 0, height: height || 0 }
}

/**
 * Send a key press (with optional modifiers) to the focused window.
 * @param {object} deps - dependencies.
 * @param {number} deps.vk - virtual key code.
 * @param {number[]} [deps.modifiers] - extra VK codes held during the press.
 * @param {number} [deps.holdMs] - how long to hold the key (20–10000 ms).
 * @param {AbortSignal} [deps.signal] - abort.
 * @returns {Promise<void>} resolves when sent.
 */
export async function pressKey({ vk, modifiers = [], holdMs = 60, signal }) {
  const hold = Math.min(10000, Math.max(20, Number(holdMs) || 60))
  const script = [
    `Add-Type -TypeDefinition @'${INPUT_CS}'@`,
    ...modifiers.map(m => `[GH]::Key([uint16]${m}, $false)`),
    `[GH]::Key([uint16]${vk}, $false)`,
    `Start-Sleep -Milliseconds ${hold}`,
    `[GH]::Key([uint16]${vk}, $true)`,
    ...modifiers.slice().reverse().map(m => `[GH]::Key([uint16]${m}, $true)`),
  ].join(';')
  await run(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', script], { signal, windowsHide: true })
}

/**
 * Move the cursor and optionally click.
 * @param {object} deps - dependencies.
 * @param {number} deps.x - screen x.
 * @param {number} deps.y - screen y.
 * @param {'none' | 'left' | 'right'} [deps.click] - click type.
 * @param {AbortSignal} [deps.signal] - abort.
 * @returns {Promise<void>} resolves when sent.
 */
export async function moveMouse({ x, y, click = 'none', signal }) {
  const script = [
    `Add-Type -TypeDefinition @'${INPUT_CS}'@`,
    `[GH]::SetCursorPos(${Math.round(x)},${Math.round(y)})`,
    ...(click === 'none' ? [] : [`[GH]::Click(${click === 'right' ? 1 : 0})`]),
  ].join(';')
  await run(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', script], { signal, windowsHide: true })
}

/**
 * Scroll the mouse wheel at the current cursor position.
 * @param {object} deps - dependencies.
 * @param {number} deps.delta - positive scrolls up, negative down (one notch ≈ 120).
 * @param {AbortSignal} [deps.signal] - abort.
 * @returns {Promise<void>} resolves when sent.
 */
export async function mouseWheel({ delta, signal }) {
  const d = Math.round(Number(delta) || 0)
  const script = [
    `Add-Type -TypeDefinition @'${INPUT_CS}'@`,
    `[GH]::Wheel(${d})`,
  ].join(';')
  await run(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', script], { signal, windowsHide: true })
}

/**
 * Drag with the mouse from one screen point to another.
 * @param {object} deps - dependencies.
 * @param {number} deps.x1 - start x.
 * @param {number} deps.y1 - start y.
 * @param {number} deps.x2 - end x.
 * @param {number} deps.y2 - end y.
 * @param {'left' | 'right'} [deps.button] - mouse button.
 * @param {AbortSignal} [deps.signal] - abort.
 * @returns {Promise<void>} resolves when sent.
 */
export async function dragMouse({ x1, y1, x2, y2, button = 'left', signal }) {
  const script = [
    `Add-Type -TypeDefinition @'${INPUT_CS}'@`,
    `[GH]::Drag(${Math.round(x1)},${Math.round(y1)},${Math.round(x2)},${Math.round(y2)},${button === 'right' ? 1 : 0})`,
  ].join(';')
  await run(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', script], { signal, windowsHide: true })
}

/**
 * List windows that have a visible title.
 * @param {AbortSignal} [signal] - abort.
 * @returns {Promise<Array<{ pid: number, process: string, title: string }>>} windows.
 */
export async function listWindows(signal) {
  const script = [
    '[Console]::OutputEncoding=[System.Text.Encoding]::UTF8',
    'Get-Process | Where-Object { $_.MainWindowTitle } | ForEach-Object { [pscustomobject]@{ pid=$_.Id; process=$_.ProcessName; title=$_.MainWindowTitle } } | ConvertTo-Json -Compress',
  ].join(';')
  const { stdout } = await run(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', script], {
    signal,
    windowsHide: true,
    maxBuffer: 4 * 1024 * 1024,
  })
  const text = String(stdout).trim()
  if (!text) return []
  try {
    const data = JSON.parse(text)
    return (Array.isArray(data) ? data : [data]).map(w => ({
      pid: Number(w.pid),
      process: String(w.process ?? ''),
      title: String(w.title ?? ''),
    }))
  } catch {
    return []
  }
}

/**
 * Bring a window to the foreground by process id.
 * @param {object} deps - dependencies.
 * @param {number} deps.pid - process id.
 * @param {AbortSignal} [deps.signal] - abort.
 * @returns {Promise<boolean>} whether activation reported success.
 */
export async function focusWindow({ pid, signal }) {
  const script = [
    `$p = Get-Process -Id ${Number(pid)} -ErrorAction Stop`,
    '$ws = New-Object -ComObject WScript.Shell',
    '$ok = $ws.AppActivate($p.Id)',
    'Start-Sleep -Milliseconds 150',
    'Write-Output ([bool]$ok)',
  ].join(';')
  const { stdout } = await run(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', script], {
    signal,
    windowsHide: true,
  })
  return String(stdout).trim().toLowerCase() === 'true'
}

/**
 * Write a small text file (used for run logs).
 * @param {string} file - path.
 * @param {string} text - content.
 * @returns {Promise<void>} resolves when written.
 */
export async function saveLog(file, text) {
  await mkdir(join(file, '..'), { recursive: true }).catch(() => {})
  await writeFile(file, text, 'utf8')
}

import { spawn, execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { existsSync } from 'node:fs'

const PS = existsSync('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe')
  ? 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'
  : 'powershell.exe'
const FRAME = fileURLToPath(new URL('./control-frame.ps1', import.meta.url))

/** 找出正在跑 control-frame.ps1 的进程（不依赖 pid 文件）。 */
export function pids() {
  try {
    const out = execFileSync(PS, ['-NoProfile', '-Command',
      "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*control-frame.ps1*' -and $_.Name -like 'powershell*' } | ForEach-Object { $_.ProcessId }"],
      { encoding: 'utf8', windowsHide: true }).trim()
    return out ? out.split(/\s+/).map(Number).filter(Boolean) : []
  } catch { return [] }
}

export function status() {
  const list = pids()
  return { running: list.length > 0, pids: list }
}

export function start() {
  const cur = status()
  if (cur.running) return cur
  const child = spawn(PS, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', FRAME, '-Seconds', '0'], {
    detached: true, stdio: 'ignore', windowsHide: true,
  })
  child.unref()
  return { running: true, pid: child.pid }
}

export function stop() {
  const list = pids()
  for (const pid of list) { try { process.kill(pid) } catch {} }
  return { running: false, stopped: list }
}

const cmd = process.argv[2] ?? 'status'
if (cmd === 'start') console.log(JSON.stringify(start()))
else if (cmd === 'stop') console.log(JSON.stringify(stop()))
else console.log(JSON.stringify(status()))

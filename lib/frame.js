/**
 * 控制蓝框：宿主半边。
 *
 * 浏览器那个按钮点一下 → 同源 fetch `/dsh-game/api/control?on=1` → 这里起
 * `tools/control-frame.ps1`；再点 → 杀掉。进程由本模块持有，DSH 退出时自会收尾。
 * @module dsh-game-hand/lib/frame
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const PS = existsSync('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe')
  ? 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'
  : 'powershell.exe'
const FRAME = fileURLToPath(new URL('../tools/control-frame.ps1', import.meta.url))

/** @type {import('node:child_process').ChildProcess | null} */
let child = null

/** 当前是否在接管中。 */
export function status() {
  const running = !!child && child.exitCode === null && !child.killed
  return { running, pid: running ? child.pid : null }
}

/** 开始接管（起蓝框）。 */
export function start() {
  const cur = status()
  if (cur.running) return cur
  child = spawn(PS, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', FRAME, '-Seconds', '0'], {
    stdio: 'ignore', windowsHide: true,
  })
  child.on('exit', () => { child = null })
  return status()
}

/** 停止接管（收蓝框）。 */
export function stop() {
  if (child) {
    try { child.kill() } catch {}
    child = null
  }
  return { running: false }
}

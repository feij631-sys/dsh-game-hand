/**
 * 常驻输入守护进程的 Node 客户端。
 *
 * 为什么：以前每次点击都 spawn 一个 PowerShell（0.7~1.5s），
 * 改成启动一次、之后只往 stdin 写一行命令（1~3ms），
 * 一次点击/滑动从"秒级"降到"几十毫秒"。
 *
 * 用法：
 *   const inp = await createInputDaemon()
 *   await inp.click(900, 700)      // 约 20~40ms
 *   await inp.move(500, 500)
 *   await inp.wheel(-1)
 *   await inp.drag(10, 10, 300, 300)
 *   await inp.key(0x20)            // 空格
 *   await inp.close()
 */
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { existsSync } from 'node:fs'

const PS = existsSync('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe')
  ? 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'
  : 'powershell.exe'

const DAEMON = fileURLToPath(new URL('../tools/input-daemon.ps1', import.meta.url))

const TIMEOUT_MS = 5000

/**
 * 启动常驻进程。
 * @returns {Promise<{send:(cmd:string)=>Promise<string>, move:Function, click:Function, drag:Function, wheel:Function, key:Function, close:Function, stats:Function}>} 客户端。
 */
export async function createInputDaemon() {
  const child = spawn(PS, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', DAEMON], {
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  })

  let buffer = ''
  const waiters = []
  const latencies = []

  child.stdout.setEncoding('utf8')
  child.stdout.on('data', (chunk) => {
    buffer += chunk
    let idx
    while ((idx = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, idx).trim()
      buffer = buffer.slice(idx + 1)
      const w = waiters.shift()
      if (w) {
        if (line.startsWith('err:')) w.reject(new Error(line))
        else w.resolve(line)
      }
    }
  })

  child.stderr.setEncoding('utf8')
  child.stderr.on('data', (s) => process.stderr.write(`[input-daemon] ${s}`))

  const exited = new Promise((resolve) => child.on('exit', resolve))

  function send(cmd) {
    return new Promise((resolve, reject) => {
      const started = Date.now()
      const timer = setTimeout(() => {
        const i = waiters.indexOf(entry)
        if (i >= 0) waiters.splice(i, 1)
        reject(new Error(`input-daemon 超时（${TIMEOUT_MS}ms）：${cmd}`))
      }, TIMEOUT_MS)
      const entry = {
        resolve: (v) => {
          clearTimeout(timer)
          latencies.push(Date.now() - started)
          resolve(v)
        },
        reject: (e) => {
          clearTimeout(timer)
          reject(e)
        },
      }
      waiters.push(entry)
      child.stdin.write(cmd + '\n')
    })
  }

  // 探活：等第一条 ok，确认 Add-Type 已经编译完
  await send('move 0 0')

  return {
    send,
    move: (x, y) => send(`move ${Math.round(x)} ${Math.round(y)}`),
    click: (x, y, button = 'left') => send(`click ${Math.round(x)} ${Math.round(y)} ${button === 'right' ? 'r' : 'l'}`),
    drag: (x1, y1, x2, y2, button = 'left') =>
      send(`drag ${Math.round(x1)} ${Math.round(y1)} ${Math.round(x2)} ${Math.round(y2)} ${button === 'right' ? 'r' : 'l'}`),
    wheel: (delta) => send(`wheel ${Math.round(delta)}`),
    key: (vk, holdMs = 40) => send(`key ${vk} ${holdMs}`),
    stats: () => ({
      calls: latencies.length,
      avgMs: latencies.length ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length) : 0,
      maxMs: latencies.length ? Math.max(...latencies) : 0,
    }),
    async close() {
      try {
        child.stdin.write('quit\n')
      } catch {}
      await Promise.race([exited, new Promise((r) => setTimeout(r, 1000))])
      try {
        child.kill()
      } catch {}
    },
  }
}

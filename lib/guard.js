/**
 * 反作弊安全闸：识别正在运行的反作弊/联机保护进程。
 *
 * 为什么需要它：模拟键鼠（SendInput）本质上是"自动化输入"，
 * 绝大多数联机游戏的反作弊会把这种行为判定为作弊并封号。
 * 所以本插件的默认策略是——**检测到就拒绝操作**，而不是"小心一点"。
 * @module dsh-game-hand/lib/guard
 */

import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const run = promisify(execFile)

/**
 * 已知的反作弊 / 联机保护进程名（小写、去扩展名）。
 * 命中任意一个就拒绝注入输入。
 */
export const ANTI_CHEAT = [
  'easyanticheat', 'easyanticheat_eos', 'eac_launcher', 'start_protected_game',
  'beservice', 'battleye', 'bedaisy', 'bstk',
  'vgc', 'vgk', 'vgtray',                     // Vanguard (Valorant / LoL)
  'faceitclient', 'faceit',
  'xigncode', 'xmag',                            // XignCode
  'gameguard', 'npggnt',                       // nProtect
  'mwshield', 'mhyprot',                       // 米哈游相关
  'tenprotect', 'teniodl',                     // 腾讯保护
  'anticheatservice', 'sguard',
  'wemod', 'cheatengine', 'cheatengine-x86_64', 'cheatengine-x86_64-sse4-avx2', // 作弊工具本身也不碰
]

/**
 * 列出当前进程名。
 * @param {AbortSignal} [signal] - abort.
 * @returns {Promise<string[]>} lowercase process names without `.exe`.
 */
export async function listProcesses(signal) {
  try {
    const { stdout } = await run('tasklist', ['/fo', 'csv', '/nh'], {
      maxBuffer: 8 * 1024 * 1024,
      signal,
      windowsHide: true,
    })
    return stdout
      .split(/\r?\n/)
      .map(line => /^"([^"]+)"/.exec(line)?.[1] ?? '')
      .filter(Boolean)
      .map(name => name.replace(/\.exe$/i, '').toLowerCase())
  } catch {
    return []
  }
}

/**
 * Detect running anti-cheat processes.
 * @param {AbortSignal} [signal] - abort.
 * @returns {Promise<{ blocked: boolean, hits: string[] }>} detection result.
 */
export async function detectAntiCheat(signal) {
  const names = await listProcesses(signal)
  // 只做**精确匹配**：短字符串 + startsWith 会把 cefrendererprocess 这类正常进程误判。
  const hits = names.filter(name => ANTI_CHEAT.includes(name))
  return { blocked: hits.length > 0, hits: [...new Set(hits)] }
}

/**
 * Refuse an input action when anti-cheat is running.
 * @param {AbortSignal} [signal] - abort.
 * @returns {Promise<string | null>} a refusal message, or null when safe.
 */
export async function refusalForInput(signal) {
  const check = await detectAntiCheat(signal)
  if (!check.blocked) return null
  return [
    '这次不按键——检测到反作弊/联机保护进程正在运行：' + check.hits.join('、'),
    '在带反作弊的联机环境里模拟输入极可能被判作弊并封号，所以插件默认拒绝。',
    '单机、离线、自建房、或反作弊没起的游戏不受影响。',
  ].join('\n')
}

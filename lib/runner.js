/**
 * 小步骤执行器：把「看 → 按 → 再看」里的一小段固定操作跑一遍。
 *
 * 这是基础框架，不是「自动玩游戏」的 AI —— 它只负责**按剧本走**：
 *   wait / key / move / click / wheel / drag / shot / focus
 * 每一步的结果都记下来，出问题就停，绝不闷头连跑。
 *
 * 安全：整段开始前先查反作弊，命中就整段拒绝（和 `game_input` 同一条闸）。
 * @module dsh-game-hand/lib/runner
 */

import { join } from 'node:path'
import { detectAntiCheat } from './guard.js'
import { toVk } from './keys.js'
import {
  captureScreen,
  dragMouse,
  focusWindow,
  foregroundRect,
  foregroundWindow,
  listWindows,
  moveMouse,
  mouseButton,
  mouseWheel,
  pressKey,
} from './native.js'

/** Hard limits so a bad script can never run away. */
export const LIMITS = {
  maxSteps: 60,
  maxTotalMs: 180000,
}

/**
 * Find a window by title substring (case-insensitive).
 * @param {string} title - substring.
 * @param {AbortSignal} [signal] - abort.
 * @returns {Promise<object | null>} the window, or null.
 */
export async function findWindow(title, signal) {
  const needle = String(title ?? '').trim().toLowerCase()
  if (!needle) return null
  const wins = await listWindows(signal)
  return wins.find(w => w.title.toLowerCase().includes(needle)) ?? null
}

/**
 * Run a small sequence of steps against the current foreground window.
 * @param {object} deps - dependencies.
 * @param {object[]} deps.steps - steps to run.
 * @param {string} [deps.window] - optional title to focus first.
 * @param {string} [deps.shotDir] - where screenshots go.
 * @param {AbortSignal} [deps.signal] - abort.
 * @returns {Promise<{ ok: boolean, text: string, shots: string[], blocked?: boolean, hits?: string[] }>} result.
 */
export async function runSteps({ steps, window, shotDir, signal }) {
  const list = Array.isArray(steps) ? steps : []
  if (!list.length) return { ok: false, text: '没有步骤：先给 steps。', shots: [] }
  if (list.length > LIMITS.maxSteps) {
    return { ok: false, text: `步骤太多（${list.length} > ${LIMITS.maxSteps}）——拆小一点。`, shots: [] }
  }

  const guard = await detectAntiCheat(signal)
  if (guard.blocked) {
    return {
      ok: false,
      blocked: true,
      hits: guard.hits,
      shots: [],
      text: [
        '这次一步都不走——检测到反作弊/联机保护进程正在运行：' + guard.hits.join('、'),
        '在带反作弊的环境里模拟输入会被判作弊，所以整段拒绝。',
        '单机、离线、自建房、或反作弊没起的游戏不受影响。',
      ].join('\n'),
    }
  }

  const lines = []
  const shots = []
  const startedAt = Date.now()
  const dir = shotDir || join(process.cwd(), 'game-shots')

  let targetPid = 0
  if (window) {
    const hit = await findWindow(window, signal)
    if (!hit) return { ok: false, text: `没找到标题包含「${window}」的窗口。`, shots: [] }
    const focused = await focusWindow({ pid: hit.pid, signal })
    if (!focused) return { ok: false, text: `找到「${hit.title}」但切不到前台（pid ${hit.pid}）。`, shots: [] }
    // 真的切过去了才算数：AppActivate 返回成功不等于窗口真的拿到焦点
    const fg = await foregroundWindow(signal)
    if (!fg || fg.pid !== hit.pid) {
      return {
        ok: false,
        shots: [],
        text: `切不到前台：现在前台是 ${fg?.process ?? '?'}「${fg?.title ?? ''}」（pid ${fg?.pid ?? '?'}），目标 ${hit.pid}。一个键都没按。`,
      }
    }
    targetPid = hit.pid
    lines.push(`0. focus ${hit.title}（pid ${hit.pid}）`)
  }

  for (let i = 0; i < list.length; i += 1) {
    if (Date.now() - startedAt > LIMITS.maxTotalMs) {
      return { ok: false, text: `跑太久（超过 ${LIMITS.maxTotalMs / 1000} 秒），先停。\n${lines.join('\n')}`, shots }
    }
    const step = list[i] ?? {}
    const n = i + 1
    const doIt = String(step.do ?? '').toLowerCase()
    try {
      // 每一步输入前都确认焦点还在目标窗口——焦点跑了就一步都别按
      if (['key', 'move', 'click', 'wheel', 'drag'].includes(doIt) && targetPid) {
        const fg = await foregroundWindow(signal)
        if (!fg || fg.pid !== targetPid) {
          return {
            ok: false,
            shots,
            text: `第 ${n} 步前焦点跑了：现在前台是 ${fg?.process ?? '?'}「${fg?.title ?? ''}」——一个键都没按。\n${lines.join('\n')}`,
          }
        }
      }
      if (doIt === 'wait') {
        const ms = Math.min(10000, Math.max(0, Number(step.ms ?? 300) || 300))
        await new Promise(r => setTimeout(r, ms))
        lines.push(`${n}. wait ${ms}ms`)
      } else if (doIt === 'key') {
        const vk = toVk(step.key)
        if (vk === null) throw new Error(`不认识的键：${step.key}`)
        const mods = (Array.isArray(step.modifiers) ? step.modifiers : []).map(toVk).filter(v => v !== null)
        await pressKey({ vk, modifiers: mods, holdMs: step.holdMs ?? 60, signal })
        lines.push(`${n}. key ${step.key}${mods.length ? ` +${step.modifiers.join('+')}` : ''}${step.holdMs ? ` ${step.holdMs}ms` : ''}`)
      } else if (doIt === 'move' || doIt === 'click') {
        const x = Number(step.x), y = Number(step.y)
        if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('move/click 需要 x、y')
        if (doIt === 'move') {
          await moveMouse({ x, y, click: 'none', signal })
          lines.push(`${n}. move (${x},${y})`)
        } else {
          // 按下和抬起之间留一帧以上的时间：30FPS 的游戏可能来不及收到「瞬间点击」
          const button = String(step.button ?? 'left')
          const holdMs = Math.min(1000, Math.max(30, Number(step.holdMs ?? 90) || 90))
          await moveMouse({ x, y, click: 'none', signal })
          await mouseButton({ button, dir: 'down', signal })
          await new Promise(r => setTimeout(r, holdMs))
          await mouseButton({ button, dir: 'up', signal })
          lines.push(`${n}. click (${x},${y}) ${button}（按住 ${holdMs}ms）`)
        }
      } else if (doIt === 'wheel') {
        const delta = Number(step.delta)
        if (!Number.isFinite(delta) || delta === 0) throw new Error('wheel 需要非零 delta')
        await mouseWheel({ delta, signal })
        lines.push(`${n}. wheel ${delta}`)
      } else if (doIt === 'drag') {
        const x1 = Number(step.x1), y1 = Number(step.y1), x2 = Number(step.x2), y2 = Number(step.y2)
        if (![x1, y1, x2, y2].every(Number.isFinite)) throw new Error('drag 需要 x1、y1、x2、y2')
        await dragMouse({ x1, y1, x2, y2, button: step.button ?? 'left', signal })
        lines.push(`${n}. drag (${x1},${y1}) → (${x2},${y2})`)
      } else if (doIt === 'focus') {
        const hit = await findWindow(step.title, signal)
        if (!hit) throw new Error(`没找到「${step.title}」`)
        const focused = await focusWindow({ pid: hit.pid, signal })
        if (!focused) throw new Error(`切不到前台：${hit.title}`)
        lines.push(`${n}. focus ${hit.title}`)
      } else if (doIt === 'shot') {
        const label = String(step.label ?? `s${n}`).replace(/[\\/:*?"<>|]/g, '_')
        const file = join(dir, `shot-${String(n).padStart(2, '0')}-${label}.png`)
        let rect
        if (step.window) rect = await foregroundRect(signal) ?? undefined
        const info = await captureScreen({ outFile: file, rect, signal })
        shots.push(info.path)
        lines.push(`${n}. shot → ${info.path}（${info.width}×${info.height}）`)
      } else {
        throw new Error(`不认识的动作：${step.do}`)
      }
    } catch (e) {
      return {
        ok: false,
        shots,
        text: `第 ${n} 步失败：${e?.message ?? e}\n${lines.join('\n')}`,
      }
    }
  }

  return {
    ok: true,
    shots,
    text: [
      `跑完 ${list.length} 步（${((Date.now() - startedAt) / 1000).toFixed(1)}s）`,
      ...lines,
      shots.length ? `截图 ${shots.length} 张` : '',
    ].filter(Boolean).join('\n'),
  }
}

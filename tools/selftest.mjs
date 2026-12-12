#!/usr/bin/env node
/**
 * dsh-game-hand 自检脚本（Windows）
 *
 * 逐项验证插件依赖的本机能力：窗口枚举、窗口几何、截屏、键鼠注入、反作弊闸。
 * 全部是**无副作用**的轻量调用：不点任何 UI、不按键进游戏、不改游戏状态。
 *
 * 用法：
 *   node tools/selftest.mjs
 *   node tools/selftest.mjs --window "酒鬼女神的酒诡"     # 额外验证截单窗口 + 切前台
 */

import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  captureScreen,
  focusWindow,
  foregroundWindow,
  listWindows,
  moveMouse,
  mouseWheel,
  pressKey,
} from '../lib/native.js'
import { detectAntiCheat } from '../lib/guard.js'

const results = []
let failed = 0

function record(name, ok, detail) {
  results.push({ name, ok, detail })
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`)
}

async function step(name, fn) {
  const started = Date.now()
  try {
    const detail = await fn()
    record(name, true, `${detail ?? ''} (${Date.now() - started}ms)`.trim())
  } catch (error) {
    record(name, false, error?.message ?? String(error))
  }
}

const argIndex = process.argv.indexOf('--window')
const argWindow = argIndex > -1 ? process.argv[argIndex + 1] : undefined

const dir = await mkdtemp(join(tmpdir(), 'dsh-game-hand-selftest-'))

try {
  console.log('== dsh-game-hand selftest ==')
  console.log(`node ${process.version}  ${process.platform}`)
  console.log('')

  await step('listWindows：能枚举窗口', async () => {
    const list = await listWindows()
    if (!Array.isArray(list) || list.length === 0) throw new Error('没有拿到窗口列表')
    const game = list.find((w) => w.title?.includes('酒鬼女神的酒诡'))
    return `${list.length} 个窗口${game ? `；找到游戏窗口 pid=${game.pid} ${game.w}x${game.h}` : ''}`
  })

  await step('foregroundWindow：能读前台窗口', async () => {
    const fg = await foregroundWindow()
    if (!fg) throw new Error('没拿到前台窗口')
    return `前台：${fg.title ?? '(未知)'} pid=${fg.pid} @${fg.x},${fg.y} ${fg.w}x${fg.h}`
  })

  await step('captureScreen：能截全屏并落盘', async () => {
    const outFile = join(dir, 'full.png')
    const meta = await captureScreen({ outFile })
    const buf = await readFile(outFile)
    if (buf.length < 5000) throw new Error(`截图太小：${buf.length} 字节`)
    if (buf[0] !== 0x89 || buf[1] !== 0x50) throw new Error('不是 PNG')
    return `${meta.width}x${meta.height}，${buf.length} 字节`
  })

  if (argWindow) {
    await step(`captureScreen：能只截窗口「${argWindow}」`, async () => {
      const list = await listWindows()
      const target = list.find((w) => w.title?.includes(argWindow))
      if (!target) throw new Error('没找到该窗口（游戏是不是没开？）')
      const outFile = join(dir, 'window.png')
      const meta = await captureScreen({ outFile, rect: target })
      const buf = await readFile(outFile)
      if (buf.length < 3000) throw new Error(`窗口截图太小：${buf.length} 字节`)
      return `${meta.width}x${meta.height}，${buf.length} 字节`
    })

    await step('focusWindow：能把目标窗口切到前台', async () => {
      const list = await listWindows()
      const target = list.find((w) => w.title?.includes(argWindow))
      if (!target) throw new Error('没找到该窗口')
      await focusWindow({ pid: target.pid })
      const fg = await foregroundWindow()
      if (fg?.pid !== target.pid) throw new Error(`切换后前台是 pid=${fg?.pid}，不是 ${target.pid}`)
      return `前台已是「${target.title}」`
    })
  }

  await step('moveMouse：鼠标移动可用（移到前台窗口左上角内侧，不点击）', async () => {
    const fg = await foregroundWindow()
    const x = Math.max(1, Math.round((fg?.x ?? 0) + 20))
    const y = Math.max(1, Math.round((fg?.y ?? 0) + 20))
    await moveMouse({ x, y })
    return `移到 ${x},${y}`
  })

  await step('mouseWheel：滚轮可用（delta=0 空转，不滚动）', async () => {
    await mouseWheel({ delta: 0 })
    return 'SendInput 已接受'
  })

  await step('pressKey：按键可用（左 Shift 空按，无副作用）', async () => {
    await pressKey({ vk: 0xa0, holdMs: 30 })
    return 'VK_LSHIFT down/up 已注入'
  })

  await step('detectAntiCheat：反作弊扫描可用', async () => {
    const verdict = await detectAntiCheat()
    return `${verdict.blocked ? '检测到' : '未检测到'}反作弊进程${verdict.hits?.length ? `：${verdict.hits.join(', ')}` : ''}`
  })

  console.log('')
  console.log(`== ${results.length - failed}/${results.length} 通过 ==`)
} finally {
  await rm(dir, { recursive: true, force: true })
}

process.exit(failed === 0 ? 0 : 1)

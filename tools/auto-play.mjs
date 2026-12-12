#!/usr/bin/env node
/**
 * 自动玩一小段：识别 → 决策 → 执行（dsh-game-hand 的三层骨架）
 *
 * 用法：
 *   node tools/auto-play.mjs --window "酒鬼女神的酒诡" --dry        # 只看它读到了什么，不动手
 *   node tools/auto-play.mjs --window "酒鬼女神的酒诡" --max 20     # 最多跑 20 步
 *
 * 三层：
 *   ① 识别层 readState()  —— 截屏 + OCR/模板，读出 TURN / 双方醉度 / 当前界面
 *   ② 策略层 decide()     —— 纯函数：状态 → 要点的按钮坐标；不碰 IO，好测
 *   ③ 循环层 run()        —— 截图 → 认 → 决策 → 点 → 等；卡住就停并留证据
 *
 * 安全：反作弊在跑直接拒绝；步数/时长上限；认不出就停（绝不瞎点）。
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

import { captureScreen, listWindows, focusWindow, moveMouse } from '../lib/native.js'
import { detectAntiCheat } from '../lib/guard.js'

const run = promisify(execFile)

const argv = process.argv.slice(2)
const arg = (name, def) => {
  const i = argv.indexOf(`--${name}`)
  return i > -1 ? (argv[i + 1] ?? true) : def
}

const WINDOW = arg('window', '酒鬼女神的酒诡')
const DRY = argv.includes('--dry')
const MAX_STEPS = Number(arg('max', 30))
const SHOT_DIR = arg('shots', join(process.cwd(), 'auto-play-shots'))
const OCR_PS1 = new URL('./win-ocr.ps1', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')

/** 我们认识的界面（认不出就报 unknown，绝不瞎点）。 */
export const PHASES = {
  TURN: 'turn',        // 选酒（骰子点数 + 就是它了 / 更改）
  CARD: 'card',        // 牌局（对决）
  CUP: 'cup',          // 选杯（选吧 / 红问号）
  RESULT: 'result',    // 过场/结算（点一下继续）
  UNKNOWN: 'unknown',
}

/** ① 识别层：截一张图，交给 Windows OCR，把文字拿回来。 */
export async function readScreen({ outFile }) {
  const meta = await captureScreen({ outFile })
  let lines = []
  try {
    const { stdout } = await run(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', OCR_PS1, '-Image', outFile],
      { maxBuffer: 8 * 1024 * 1024, windowsHide: true },
    )
    const parsed = JSON.parse(String(stdout).trim().split('\n').pop())
    lines = parsed?.lines ?? []
  } catch (error) {
    return { meta, lines: [], ocrError: error?.message ?? String(error) }
  }
  return { meta, lines }
}

/** 把 OCR 结果折成状态。只认我们确定的东西；拿不准就 UNKNOWN。 */
export function parseState(lines) {
  const text = lines.map((l) => l.text).join(' ').toUpperCase()
  const num = (re) => {
    const m = text.match(re)
    return m ? Number(m[1]) : null
  }
  const turn = num(/TURN\s*(\d+)/)
  const you = num(/YOU[^0-9]{0,6}(\d+)/)
  const femme = num(/FEMME[^0-9]{0,6}(\d+)/)

  let phase = PHASES.UNKNOWN
  if (/对决/.test(text)) phase = PHASES.CARD
  else if (/就是它了|更改/.test(text)) phase = PHASES.TURN
  else if (/选吧|查看状态/.test(text)) phase = PHASES.CUP
  else if (turn !== null) phase = PHASES.RESULT
  return { phase, turn, you, femme, raw: text.slice(0, 300) }
}

/** ② 策略层：状态 → 动作。纯函数，返回 {click:{x,y}, why} 或 {wait:true}。 */
export function decide(state, geo) {
  if (state.phase === PHASES.UNKNOWN) return { stop: 'UNKNOWN_PHASE', why: '认不出界面，停下来留证据' }
  if (state.phase === PHASES.RESULT) return { click: geo.center, why: '过场，点一下继续' }
  if (state.phase === PHASES.CARD) return { click: geo.duel, why: '跳过牌局（本轮不用卡）' }
  if (state.phase === PHASES.TURN) return { click: geo.confirm, why: '默认确认（选酒要靠模板匹配才能挑度数）' }
  if (state.phase === PHASES.CUP) return { click: geo.cupMiddle, why: '点中间那杯' }
  return { stop: 'NO_RULE', why: '没有对应规则' }
}

/** ③ 循环层：截图 → 认 → 决策 → 点。 */
export async function runAutoPlay() {
  const guard = await detectAntiCheat()
  if (guard.blocked) {
    console.error(`拒绝：检测到反作弊进程 ${guard.hits.join('、')}`)
    return { ok: false, reason: 'anticheat' }
  }

  const windows = await listWindows()
  const target = windows.find((w) => w.title?.includes(WINDOW))
  if (!target) {
    console.error(`没找到标题包含「${WINDOW}」的窗口`)
    return { ok: false, reason: 'no-window' }
  }
  await focusWindow({ pid: target.pid })

  const geo = {
    center: { x: Math.round(target.x + target.w / 2), y: Math.round(target.y + target.h / 2) },
    confirm: { x: Math.round(target.x + target.w * 0.885), y: Math.round(target.y + target.h * 0.73) },
    duel: { x: Math.round(target.x + target.w * 0.885), y: Math.round(target.y + target.h * 0.73) },
    cupMiddle: { x: Math.round(target.x + target.w / 2), y: Math.round(target.y + target.h * 0.49) },
  }

  await mkdir(SHOT_DIR, { recursive: true })
  const log = []

  for (let step = 1; step <= MAX_STEPS; step++) {
    const shot = join(SHOT_DIR, `step-${String(step).padStart(2, '0')}.png`)
    const { meta, lines, ocrError } = await readScreen({ outFile: shot })
    const state = parseState(lines)
    const action = decide(state, geo)
    log.push({ step, phase: state.phase, turn: state.turn, you: state.you, femme: state.femme, action, ocrError })
    console.log(
      `#${step} phase=${state.phase} turn=${state.turn ?? '?'} you=${state.you ?? '?'} femme=${state.femme ?? '?'}` +
        ` → ${action.why ?? action.stop}`,
    )
    if (action.stop) {
      await writeFile(join(SHOT_DIR, 'last-state.json'), JSON.stringify({ state, log }, null, 2), 'utf8')
      return { ok: false, reason: action.stop, log, shot: meta?.path }
    }
    if (!DRY && action.click) {
      await moveMouse({ x: action.click.x, y: action.click.y })
      await run('powershell.exe', ['-NoProfile', '-Command',
        `Add-Type -TypeDefinition 'using System;using System.Runtime.InteropServices;public class C{[DllImport("user32.dll")]public static extern void mouse_event(uint f,uint x,uint y,uint d,IntPtr e);}';` +
        `[C]::mouse_event(0x0002,0,0,0,[IntPtr]::Zero);Start-Sleep -Milliseconds 40;[C]::mouse_event(0x0004,0,0,0,[IntPtr]::Zero)`],
      { windowsHide: true })
      await new Promise((r) => setTimeout(r, 1200))
    } else {
      await new Promise((r) => setTimeout(r, 200))
    }
  }

  await writeFile(join(SHOT_DIR, 'last-state.json'), JSON.stringify({ log }, null, 2), 'utf8')
  return { ok: true, log }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const result = await runAutoPlay()
  console.log(`\n== ${result.ok ? '跑完' : '停下'} ==  ${result.reason ?? ''}`)
  process.exit(result.ok ? 0 : 1)
}


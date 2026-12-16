#!/usr/bin/env node
/**
 * 自动玩一小段：识别 → 决策 → 执行（dsh-game-hand 的三层骨架）
 *
 * 用法：
 *   node tools/auto-play.mjs --window "酒鬼女神的酒诡" --dry        # 只看它读到了什么，不动手
 *   node tools/auto-play.mjs --window "酒鬼女神的酒诡" --max 20     # 最多跑 20 步
 *
 * 三层：
 *   ① 识别层 readState()  —— 截屏 + OCR，读出 TURN / 双方醉度 / 当前界面
 *   ② 策略层 decide()     —— 纯函数：状态 → 要点的按钮坐标；不碰 IO，好测
 *   ③ 循环层 run()        —— 截图 → 认 → 决策 → 点 → 等；卡住就停并留证据
 *
 * 安全：反作弊在跑直接拒绝；步数/时长上限；认不出就停（绝不瞎点）。
 *
 * 2026-12-16：
 *   - 识别改走 `tools/ocr.py`（tesseract）：旧 win-ocr.ps1（Windows.Media.Ocr）在这台机器上
 *     依赖缺失、一直失败 → 认出来的永远是 UNKNOWN。
 *   - 点击改走 `lib/input-daemon.mjs`（常驻进程，毫秒级）：旧路每点一次都要起 PowerShell。
 *   - 阶段判断：TURN 字样的数字只出现在选酒界面 → 认到 TURN 数就是 TURN。
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { existsSync } from 'node:fs'

import { captureScreen, listWindows, focusWindow } from '../lib/native.js'
import { detectAntiCheat } from '../lib/guard.js'
import { createInputDaemon } from '../lib/input-daemon.mjs'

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
const OCR_PY = new URL('./ocr.py', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const PY = existsSync('C:\\Users\\feiji\\.dsh\\bili-duty\\.venv\\Scripts\\python.exe')
  ? 'C:\\Users\\feiji\\.dsh\\bili-duty\\.venv\\Scripts\\python.exe'
  : arg('python', 'python')

/** 我们认识的界面（认不出就报 unknown，绝不瞎点）。 */
export const PHASES = {
  TURN: 'turn',        // 选酒（骰子点数 + 就是它了 / 更改）
  CARD: 'card',        // 牌局（对决）
  CUP: 'cup',          // 选杯（选吧 / 红问号）
  RESULT: 'result',    // 过场/结算（点一下继续）
  UNKNOWN: 'unknown',
}

/** ① 识别层：截一张图 → ocr.py 读出数字。 */
export async function readScreen({ outFile }) {
  const meta = await captureScreen({ outFile })
  let nums = null
  let ocrError = null
  try {
    const { stdout } = await run(PY, [OCR_PY, outFile], { maxBuffer: 8 * 1024 * 1024, windowsHide: true })
    nums = JSON.parse(String(stdout).trim().split('\n').pop())
  } catch (error) {
    ocrError = error?.message ?? String(error)
  }
  return { meta, nums, ocrError }
}

/** 把 OCR 结果折成状态。只认我们确定的东西；拿不准就 UNKNOWN。 */
export function parseState(nums, text = '') {
  const n = nums ?? {}
  const turn = Number.isFinite(n.turn) ? n.turn : null
  const you = Number.isFinite(n.you) ? n.you : null
  const femme = Number.isFinite(n.femme) ? n.femme : null

  let phase = PHASES.UNKNOWN
  // 模板匹配（ocr.py 的 phase）：最可靠，优先用
  if (n.phase === 'turn' || n.phase === 'card' || n.phase === 'cup') phase = PHASES[n.phase.toUpperCase()]
  else if (/对决/.test(text)) phase = PHASES.CARD
  else if (/就是它了|更改/.test(text)) phase = PHASES.TURN
  else if (/选吧|查看状态/.test(text)) phase = PHASES.CUP
  else if (turn !== null) phase = PHASES.TURN   // TURN 数字只在选酒界面出现
  return { phase, turn, you, femme, youMax: n.you_max ?? null, femmeMax: n.femme_max ?? null }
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

  // listWindows 给的是逻辑像素；截图（DPI 感知后）和 SetCursorPos 是物理像素。
  // 用「截图宽 ÷ 逻辑屏宽」求缩放（125% 屏 = 1.25）。先截一张探针图拿宽度。
  await mkdir(SHOT_DIR, { recursive: true })
  const probeMeta = await captureScreen({ outFile: join(SHOT_DIR, 'probe.png') })
  let logicalW = 0
  try {
    const r = await run(POWERSHELL, ['-NoProfile', '-Command',
      'Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SystemInformation]::VirtualScreen.Width'],
      { windowsHide: true })
    logicalW = Number(String(r.stdout).trim()) || 0
  } catch {}
  const K = logicalW > 0 && probeMeta.width > 0 ? probeMeta.width / logicalW : 1

  const geo = {
    center: { x: Math.round(target.x + target.w / 2), y: Math.round(target.y + target.h / 2) },
    confirm: { x: Math.round(target.x + target.w * 0.885), y: Math.round(target.y + target.h * 0.722) },
    duel: { x: Math.round(target.x + target.w * 0.885), y: Math.round(target.y + target.h * 0.782) },
    cupMiddle: { x: Math.round(target.x + target.w / 2), y: Math.round(target.y + target.h * 0.655) },
    xuanba: { x: Math.round(target.x + target.w / 2), y: Math.round(target.y + target.h * 0.833) },
  }

  await mkdir(SHOT_DIR, { recursive: true })
  const log = []
  let input = null
  if (!DRY) input = await createInputDaemon()

  try {
    for (let step = 1; step <= MAX_STEPS; step++) {
      const shot = join(SHOT_DIR, `step-${String(step).padStart(2, '0')}.png`)
      const { meta, nums, ocrError } = await readScreen({ outFile: shot })
      const state = parseState(nums, nums?.text ?? '')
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
      if (input && action.click) {
        const px = Math.round(action.click.x * K)
        const py = Math.round(action.click.y * K)
        await input.move(px, py)
        await new Promise((r) => setTimeout(r, 260)) // 先悬停：游戏要「看到鼠标在按钮上」才认点击
        await input.click(px, py)
        if (state.phase === PHASES.CUP) {
          // 选完杯还要点「选吧」确认（光点杯子只是选中）
          await new Promise((r) => setTimeout(r, 300))
          const bx = Math.round(geo.xuanba.x * K)
          const by = Math.round(geo.xuanba.y * K)
          await input.move(bx, by)
          await new Promise((r) => setTimeout(r, 260))
          await input.click(bx, by)
        }
        await new Promise((r) => setTimeout(r, 1200))
      } else {
        await new Promise((r) => setTimeout(r, 200))
      }
    }
  } finally {
    if (input) await input.close()
  }

  await writeFile(join(SHOT_DIR, 'last-state.json'), JSON.stringify({ log }, null, 2), 'utf8')
  return { ok: true, log }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const result = await runAutoPlay()
  console.log(`\n== ${result.ok ? '跑完' : '停下'} ==  ${result.reason ?? ''}`)
  process.exit(result.ok ? 0 : 1)
}

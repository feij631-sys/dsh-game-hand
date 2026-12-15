/**
 * dsh-game-hand —— 让 AI 能玩本机端游。
 *
 * 四件事：
 *   1. `game_look`：截屏（看画面）
 *   2. `game_input`：模拟键鼠（按键 / 移动 / 点击 / 滚轮 / 拖拽）
 *   3. `game_window`：列出窗口、把游戏窗口切到前台
 *   4. `game_guard`：查当前有没有反作弊在跑（决定能不能动手）
 *
 * 设计取舍：**不读游戏内存、不做透视/自瞄**——只做「像人一样看和按」，
 * 这样才能对任意端游通用；代价是「聪明程度」全靠模型看图判断。
 * 反作弊在跑时，`game_input` 一律拒绝。
 * @module dsh-game-hand
 */

import { join } from 'node:path'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { detectAntiCheat, refusalForInput } from './lib/guard.js'
import { toVk } from './lib/keys.js'
import { runSteps } from './lib/runner.js'
import { registerControlRoute } from './lib/control-route.js'
import { status as frameStatus } from './lib/frame.js'
import {
  captureScreen,
  dragMouse,
  focusWindow,
  foregroundRect,
  listWindows,
  moveMouse,
  mouseWheel,
  pressKey,
} from './lib/native.js'

/** Tools this plugin needs. */
export const inject = ['tools', 'webServer']

/** Canonical text result shape. */
function textOutput() {
  return {
    schema: {
      type: 'object',
      additionalProperties: false,
      properties: { text: { type: 'string', required: true } },
    },
    render: (_args, value) => [{ type: 'text', text: value.text }],
  }
}

/**
 * Register the game tools.
 * @param {object} ctx - plugin context.
 * @returns {void}
 */
export function apply(ctx) {
  ctx.effect(() => ctx.tools.register(lookTool()))
  ctx.effect(() => ctx.tools.register(inputTool()))
  ctx.effect(() => ctx.tools.register(windowTool()))
  ctx.effect(() => ctx.tools.register(guardTool()))
  ctx.effect(() => ctx.tools.register(runTool()))
  registerControlRoute(ctx)
}

/**
 * `game_look`: screenshot for the model to see.
 * @returns {object} tool definition.
 */
function lookTool() {
  return defineTool({
    name: 'game_look',
    description: '截一张当前屏幕（用于「看」游戏画面）。返回图片路径与分辨率；随后自己读这张图判断该怎么操作。',
    parameters: {
      note: { type: 'string', description: '备注（可选），会写进返回里方便记。' },
      window: { type: 'boolean', description: '只截当前前台窗口（默认截整块屏幕）。只截游戏窗口更省事、也更少照到桌面别的东西。' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          text: { type: 'string', required: true },
          image: { type: 'string' },
          width: { type: 'integer' },
          height: { type: 'integer' },
        },
      },
      render: (_args, value) => [
        { type: 'text', text: value.text },
        ...(value.image ? [{ type: 'image', path: value.image }] : []),
      ],
    },
    timeoutMs: 30000,
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)
      const file = join(process.cwd(), 'game-shots', `shot-${stamp}.png`)
      let rect = null
      if (args?.window) rect = await foregroundRect(exec?.signal)
      const info = await captureScreen({ outFile: file, rect: rect ?? undefined, signal: exec?.signal })
      const guard = await detectAntiCheat(exec?.signal)
      const warn = guard.blocked
        ? `\n⚠️ 检测到反作弊：${guard.hits.join('、')} —— 可以看，但不能按键。`
        : ''
      const where = rect ? `（只截前台窗口 ${rect.w}×${rect.h} @ ${rect.x},${rect.y}）` : ''
      return {
        text: `截屏完成 ${info.width}×${info.height}${where}\n${info.path}${args?.note ? `\n备注：${args.note}` : ''}${warn}`,
        image: info.path,
        width: info.width,
        height: info.height,
      }
    },
  })
}

/**
 * `game_input`: keys, mouse moves, clicks, wheel, drag.
 * @returns {object} tool definition.
 */
function inputTool() {
  return defineTool({
    name: 'game_input',
    description: '给当前窗口发键鼠输入：按键（可带修饰键、可长按）、移动/点击鼠标、滚轮、拖拽。反作弊在跑时会被拒绝。',
    parameters: {
      action: {
        type: 'string',
        required: true,
        enum: ['key', 'move', 'click', 'wheel', 'drag'],
        description: 'key=按键；move=移动鼠标；click=移动并点击；wheel=滚轮；drag=拖拽。',
      },
      key: { type: 'string', description: 'action=key 时的键名：w/a/s/d、space、enter、esc、数字、f1…f12、home/end、pageup/pagedown，也可以给 0x41 这样的虚拟键码。' },
      modifiers: {
        type: 'array',
        items: { type: 'string' },
        description: '按住不放的修饰键，如 ["shift"]、["ctrl"] 做按住疾跑。',
      },
      x: { type: 'integer', description: 'action=move/click 时的屏幕 x。' },
      y: { type: 'integer', description: 'action=move/click 时的屏幕 y。' },
      button: { type: 'string', enum: ['left', 'right'], description: '点击/拖拽键，默认 left。' },
      holdMs: { type: 'integer', description: '按键持续时间（毫秒，20–10000），默认 60。' },
      delta: { type: 'integer', description: 'action=wheel 时的滚动量：正数向上，负数向下（一格约 120）。' },
      x1: { type: 'integer', description: 'action=drag 时起点 x。' },
      y1: { type: 'integer', description: 'action=drag 时起点 y。' },
      x2: { type: 'integer', description: 'action=drag 时终点 x。' },
      y2: { type: 'integer', description: 'action=drag 时终点 y。' },
    },
    output: textOutput(),
    timeoutMs: 30000,
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const refusal = await refusalForInput(exec?.signal)
      if (refusal) return { text: refusal }
      if (!frameStatus().running) {
        return { text: '没在接管状态：先在输入框工具条点「让大肥鱼接管你的电脑」，蓝框亮起后才动手。' }
      }

      const action = String(args?.action ?? '')
      if (action === 'key') {
        const vk = toVk(args?.key)
        if (vk === null) return { text: `不认识的键：${args?.key}` }
        const mods = (args?.modifiers ?? []).map(toVk).filter(v => v !== null)
        await pressKey({ vk, modifiers: mods, holdMs: args?.holdMs ?? 60, signal: exec?.signal })
        return { text: `已按键：${args?.key}${mods.length ? `（按住 ${(args.modifiers ?? []).join('+')}）` : ''}` }
      }
      if (action === 'move' || action === 'click') {
        const x = Number(args?.x)
        const y = Number(args?.y)
        if (!Number.isFinite(x) || !Number.isFinite(y)) return { text: 'move/click 需要 x、y。' }
        await moveMouse({ x, y, click: action === 'click' ? (args?.button ?? 'left') : 'none', signal: exec?.signal })
        return { text: `鼠标已到 (${x}, ${y})${action === 'click' ? `，${args?.button ?? 'left'} 键点击` : ''}` }
      }
      if (action === 'wheel') {
        const delta = Number(args?.delta)
        if (!Number.isFinite(delta) || delta === 0) return { text: 'wheel 需要非零的 delta（正数向上，负数向下）。' }
        await mouseWheel({ delta, signal: exec?.signal })
        return { text: `滚轮 ${delta > 0 ? '上' : '下'}滚 ${Math.abs(delta)}` }
      }
      if (action === 'drag') {
        const x1 = Number(args?.x1), y1 = Number(args?.y1)
        const x2 = Number(args?.x2), y2 = Number(args?.y2)
        if (![x1, y1, x2, y2].every(Number.isFinite)) return { text: 'drag 需要 x1、y1、x2、y2。' }
        await dragMouse({ x1, y1, x2, y2, button: args?.button ?? 'left', signal: exec?.signal })
        return { text: `已从 (${x1}, ${y1}) 拖到 (${x2}, ${y2})（${args?.button ?? 'left'} 键）` }
      }
      return { text: `不认识的动作：${action}` }
    },
  })
}

/**
 * `game_window`: list windows / focus the game window.
 * @returns {object} tool definition.
 */
function windowTool() {
  return defineTool({
    name: 'game_window',
    description: '列出有标题的窗口，或把某个窗口（通常是游戏）切到前台。按键前先确认游戏窗口在前台。',
    parameters: {
      action: {
        type: 'string',
        required: true,
        enum: ['list', 'focus'],
        description: 'list=列出窗口；focus=切到前台。',
      },
      pid: { type: 'integer', description: 'action=focus 时的进程 id（从 list 里拿）。' },
      title: { type: 'string', description: 'action=focus 时按标题包含匹配（pid 优先）。' },
    },
    output: textOutput(),
    timeoutMs: 30000,
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const action = String(args?.action ?? '')
      if (action === 'list') {
        const wins = await listWindows(exec?.signal)
        if (!wins.length) return { text: '没找到有标题的窗口。' }
        const lines = wins
          .sort((a, b) => a.pid - b.pid)
          .map(w => `${w.pid}\t${w.process}\t${w.x},${w.y} ${w.w}×${w.h}\t${w.title}`)
        return { text: `窗口（pid / 进程 / 位置+大小 / 标题）：\n${lines.join('\n')}` }
      }
      if (action === 'focus') {
        let target = Number(args?.pid)
        if (!Number.isFinite(target) || target <= 0) {
          const needle = String(args?.title ?? '').trim().toLowerCase()
          if (!needle) return { text: 'focus 需要 pid 或 title。' }
          const wins = await listWindows(exec?.signal)
          const hit = wins.find(w => w.title.toLowerCase().includes(needle))
          if (!hit) return { text: `没找到标题包含「${args?.title}」的窗口。` }
          target = hit.pid
        }
        const ok = await focusWindow({ pid: target, signal: exec?.signal })
        return { text: ok ? `已把 pid ${target} 的窗口切到前台。` : `尝试切换 pid ${target} 失败（可能没有可见窗口）。` }
      }
      return { text: `不认识的动作：${action}` }
    },
  })
}

/**
 * `game_run`: run a small scripted sequence (the basic frame).
 * @returns {object} tool definition.
 */
function runTool() {
  return defineTool({
    name: 'game_run',
    description: '按顺序跑一小段固定操作（等待 / 按键 / 鼠标 / 滚轮 / 拖拽 / 截图），用来「先走一遍」验证游戏能不能被操作。这是基础框架：它只按剧本走，不会自动判断画面。反作弊在跑时整段拒绝。',
    parameters: {
      steps: {
        type: 'array',
        required: true,
        items: { type: 'object', additionalProperties: true },
        description: '步骤列表，每步一个对象：{do:"wait",ms} / {do:"key",key,holdMs,modifiers} / {do:"move"|"click",x,y,button} / {do:"wheel",delta} / {do:"drag",x1,y1,x2,y2} / {do:"shot",label,window} / {do:"focus",title}',
      },
      window: { type: 'string', description: '开始前先把标题包含这个词的窗口切到前台（可选）。' },
      note: { type: 'string', description: '备注（可选）。' },
    },
    output: textOutput(),
    timeoutMs: 240000,
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      if (!frameStatus().running) {
        return { text: '没在接管状态：先在输入框工具条点「让大肥鱼接管你的电脑」，蓝框亮起后才动手。' }
      }
      const res = await runSteps({
        steps: args?.steps,
        window: args?.window,
        signal: exec?.signal,
      })
      const head = args?.note ? `备注：${args.note}\n` : ''
      return { text: head + res.text }
    },
  })
}

/**
 * `game_guard`: report anti-cheat status.
 * @returns {object} tool definition.
 */
function guardTool() {
  return defineTool({
    name: 'game_guard',
    description: '检查本机是否有反作弊/联机保护进程在运行（EAC、BattlEye、Vanguard、TenProtect 等）。有的话不要按键。',
    parameters: {},
    output: textOutput(),
    timeoutMs: 20000,
    isConcurrencySafe: () => true,
    async execute(_args, exec) {
      const check = await detectAntiCheat(exec?.signal)
      if (!check.blocked) {
        return { text: '没检测到反作弊进程，可以操作（单机/离线/自建房的常见状态）。' }
      }
      return {
        text: [
          '检测到反作弊：' + check.hits.join('、'),
          '在这种环境里模拟输入可能被判作弊，插件会拒绝按键。',
          '如果确实只是单机游戏顺带开着这些服务，请自己判断风险。',
        ].join('\n'),
      }
    },
  })
}

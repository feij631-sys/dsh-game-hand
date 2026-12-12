#!/usr/bin/env node
/**
 * 命令行跑一小段步骤（基础框架的「先走一遍」）。
 *
 * 用法：
 *   node tools/play.mjs --steps plan.json
 *   node tools/play.mjs --steps plan.json --window 记事本
 *
 * plan.json 形如：
 * {
 *   "window": "记事本",
 *   "steps": [
 *     { "do": "wait", "ms": 300 },
 *     { "do": "key", "key": "a" },
 *     { "do": "shot", "label": "after-a" }
 *   ]
 * }
 */

import fs from 'node:fs'
import { runSteps } from '../lib/runner.js'

const argv = process.argv.slice(2)
const get = (name, fallback) => {
  const i = argv.indexOf(`--${name}`)
  return i >= 0 ? argv[i + 1] : fallback
}

const file = get('steps')
if (!file) {
  console.error('用法: node tools/play.mjs --steps plan.json [--window 标题]')
  process.exit(2)
}

let plan
try {
  plan = JSON.parse(fs.readFileSync(file, 'utf8'))
} catch (e) {
  console.error('读不了步骤文件：' + e.message)
  process.exit(2)
}

const res = await runSteps({
  steps: plan.steps,
  window: get('window', plan.window),
  shotDir: plan.shotDir,
})

console.log(res.text)
if (!res.ok) process.exit(1)

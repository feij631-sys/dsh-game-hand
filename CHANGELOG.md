# Changelog

## 0.4.2

- 新增 **`tools/selftest.mjs` 自检脚本**：装完先跑一遍，逐项验证窗口枚举 / 前台窗口几何 / 全屏截屏 / 单窗口截屏 / 窗口聚焦 / 鼠标移动 / 滚轮 / 按键注入 / 反作弊扫描，全部无副作用
  - `node tools/selftest.mjs`（7 项基础）
  - `node tools/selftest.mjs --window "窗口标题里的字"`（再加截单窗口 + 切前台，共 9 项）
- README「开发」新增自检说明与本机实测结果（Windows 11 / Node 24 / 9-9 通过）

## 0.4.1

- **焦点核对**：`game_run` 在切窗口后会核对前台窗口的 pid；每步输入前再核一次。焦点跑了就一步都不按（真机测试踩到：AppActivate 返回成功，但按键跑到了开始菜单/别的窗口）
- 新增 `foregroundWindow()`：返回前台窗口的 pid / 进程 / 标题 / 位置

## 0.4.0

- 新增 **`game_run`**：按剧本跑一小段固定操作（等待/按键/鼠标/滚轮/拖拽/截图/切窗口），是「先走一遍」的基础框架
- 新增命令行入口 `tools/play.mjs`：`node tools/play.mjs --steps plan.json`，不用重启 DSH 就能先跑
- 键名映射拆到 `lib/keys.js`，工具和 runner 共用一套
- 安全闸仍是「反作弊在跑就整段拒绝」，另有步数/总时长上限，防跑飞

## 0.3.0

- `game_window` 现在返回每个窗口的**位置和大小**（x,y,w×h），鼠标坐标可以按窗口算
- `game_look` 新增 `window` 参数：只截当前前台窗口，不照桌面别的东西
- `captureScreen` 支持按矩形截取（为后续「只截游戏画面」打基础）

## 0.2.0

- 新增 `game_window`：列出有标题的窗口、按 pid/标题把游戏切到前台
- `game_input` 新增 `wheel`（滚轮）与 `drag`（拖拽）
- 修复左键/右键点击的 `SendInput` 标志位
- 修复窗口标题在中文环境下的 UTF-8 输出
- 补充 README、安全说明、玩法示例、MIT License
- 反作弊名单与「检测到就拒绝」策略保持不变

## 0.1.0

- 首个版本：`game_look` 截屏、`game_input` 按键/移动/点击、`game_guard` 反作弊闸
- 只做「看画面 + 模拟键鼠」，不读内存、不做透视/自瞄

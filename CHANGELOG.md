# Changelog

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

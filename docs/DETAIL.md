# 游戏之手 · dsh-game-hand

给 DSH 里的 AI 装一双「眼睛 + 手」，让它能像人一样看画面、按键盘鼠标，
从而玩本机 Windows 端游。

## 四个工具

- `game_look`：截屏看画面
- `game_input`：按键 / 鼠标移动 / 点击 / 滚轮 / 拖拽
- `game_window`：列出窗口、把游戏切到前台
- `game_guard`：检测反作弊，决定能不能动手

## 一条红线

**不读游戏内存、不做透视/自瞄、不绕过反作弊。**
检测到 EAC / BattlEye / Vanguard 等进程时，`game_input` 直接拒绝。
只建议在单机、离线、自建房、私人服务器里用。

## 用它

```text
game_window { "action": "focus", "title": "Minecraft" }
game_look {}
game_input { "action": "key", "key": "w", "holdMs": 800 }
```

更多见 [玩法示例](./EXAMPLES.md)，安全边界见 [安全说明](./SAFETY.md)。

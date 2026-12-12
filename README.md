# dsh-game-hand 🎮🐟

让 **DeepSeek Harness（DSH）** 里的 AI 能玩本机 **Windows 端游**：
截屏看画面 → 决定动作 → 模拟键鼠。**不读游戏内存、不做透视/自瞄**，所以对任意端游通用；
同时带一道反作弊安全闸——检测到 EAC / BattlEye / Vanguard 等进程就拒绝按键。

> 不是「只支持 MC」的专用脚本，而是一只通用的「眼睛 + 手」。
> 聪明程度取决于模型看图判断；它不会替你开挂，也不会绕过反作弊。

## 能做什么

| 工具 | 作用 |
| --- | --- |
| `game_look` | 截一张当前屏幕（可选只截前台窗口），返回图片路径和分辨率 |
| `game_input` | 按键（可长按、可带 Shift/Ctrl）、鼠标移动/左键/右键、滚轮、拖拽 |
| `game_window` | 列出有标题的窗口（带位置/大小），把游戏窗口切到前台 |
| `game_guard` | 检查有没有反作弊/联机保护进程在跑 |
| `game_run` | 按剧本跑一小段（等待/按键/鼠标/截图）——「先走一遍」的基础框架 |

一次典型循环：

1. `game_window` → `focus` 把游戏切到前台
2. `game_look` 看画面
3. `game_input` 按键 / 点鼠标
4. 回到 2，直到目标完成

## 不能做什么（红线）

- ❌ 不读游戏内存、不修改游戏数据
- ❌ 不做透视、自瞄、加速、无敌等外挂功能
- ❌ 不绕过、不对抗反作弊
- ❌ 不在带反作弊的联机环境里模拟输入（插件会直接拒绝）

模拟键鼠在绝大多数联机游戏的用户协议里都属于「自动化/作弊」。
**单机、离线、自建房、私人服务器**是安全区；联机请先确认游戏规则。
用本插件导致的封号、处罚，由使用者自己承担。

## 安装

要求：Windows 10/11、DSH 0.2.x、Node 22.19+ / 24+。

```bash
dsh plugin --profile desktop add github:feij631-sys/dsh-game-hand
```

装完重启 DSH（或在插件管理里重新加载 `dsh-game-hand`），工具列表里会出现
`game_look` / `game_input` / `game_window` / `game_guard`。

本地开发时也可以直接 link：

```bash
git clone https://github.com/feij631-sys/dsh-game-hand.git
dsh plugin --profile desktop add link:D:\path\to\dsh-game-hand
```

## 用法示例

### 1. 找到并聚焦游戏窗口

```text
game_window { "action": "list" }
game_window { "action": "focus", "title": "Minecraft" }
```

`list` 会给出每个窗口的位置和大小（`x,y 宽×高`），鼠标坐标可以按这个算。

### 2. 看画面

```text
game_look {}
game_look { "window": true }   // 只截当前前台窗口
```

返回里带图片路径，模型会自己读图判断。

### 3. 按键 / 走路

```text
game_input { "action": "key", "key": "w", "holdMs": 800 }
game_input { "action": "key", "key": "space" }
game_input { "action": "key", "key": "w", "modifiers": ["shift"], "holdMs": 600 }
```

### 4. 鼠标

```text
game_input { "action": "move", "x": 960, "y": 540 }
game_input { "action": "click", "x": 960, "y": 540, "button": "left" }
game_input { "action": "wheel", "delta": -240 }
game_input { "action": "drag", "x1": 960, "y1": 540, "x2": 1200, "y2": 540 }
```

### 5. 安全闸

```text
game_guard {}
```

有反作弊时它会告诉你命中了哪些进程，`game_input` 会拒绝执行。

### 6. 跑一小段（基础框架）

先不追求「自己会玩」，只验证「看 → 按 → 再看」这条链路通不通：

```text
game_run {
  window: "记事本",
  steps: [
    { do: "wait", ms: 300 },
    { do: "key", key: "a" },
    { do: "shot", label: "after-a" }
  ]
}
```

它按顺序执行、逐步报告结果，出问题就停在出错那一步（不闷头连跑）。
切窗口后会**核对前台真的是它**，每一步输入前再核一次；焦点跑了就一步都不按。
另有步数（≤60）和总时长（≤180 秒）上限。

不用重启 DSH 的命令行入口（同一个 runner）：

```bash
node tools/play.mjs --steps plan.json
```

## 权限与隐私

- 截屏：会读取当前屏幕画面（可能包含桌面上的其他窗口）。截图默认落在
  当前工作目录的 `game-shots/`，已加入 `.gitignore`。
- 键鼠：会向**当前前台窗口**发送输入；先 `game_window focus` 确认目标。
- 进程：只用 `tasklist` 读进程名做反作弊判断，不读进程内存。
- 网络：插件本身不联网；所有判断都在本地。

## 工作原理

```text
index.js        工具注册（game_look / game_input / game_window / game_guard / game_run）
lib/native.js   PowerShell + .NET：CopyFromScreen 截屏、SendInput 注入、AppActivate 聚焦、窗口坐标
lib/guard.js    tasklist 进程名精确匹配反作弊
lib/keys.js     键名 → 虚拟键码（工具和 runner 共用）
lib/runner.js   按剧本跑一小段步骤（基础框架）
tools/play.mjs  命令行入口：node tools/play.mjs --steps plan.json
```

没有第三方二进制，没有驱动，不注入游戏进程。

## 已知限制

- 仅 Windows（依赖 user32 / PowerShell）。
- 只能操作**前台窗口**；最小化/后台窗口需要先切前台。
- 截屏是整块虚拟屏幕，多显示器时坐标要按虚拟屏幕算。
- 反作弊名单是进程名精确匹配，新反作弊可能未收录；插件不是保险，规则风险要自己判断。
- 对 3D 游戏来说，「看图 → 按键」的精度有限，适合单机、慢节奏、UI 明确的游戏。

## 开发

```bash
git clone https://github.com/feij631-sys/dsh-game-hand.git
cd dsh-game-hand
node --check index.js
node --check lib/native.js
```

改完在 DSH 插件管理里重新加载，或重启 DSH。

### 自检（装完先跑这个）

```bash
node tools/selftest.mjs                         # 7 项基础能力
node tools/selftest.mjs --window "窗口标题里的字"  # 再加 2 项：截单窗口 + 切前台
```

它会逐项打印 `PASS/FAIL`：窗口枚举、前台窗口几何、全屏截屏、单窗口截屏、
窗口聚焦、鼠标移动、滚轮、按键注入、反作弊扫描。全部是**无副作用**的调用
（不点 UI、不往游戏里按键），失败项会带原因。

参考结果（Windows 11 / Node 24 / 单机游戏窗口化 1742×1166）：

```
== 9/9 通过 ==
```

## License

MIT © dsh-game-hand contributors

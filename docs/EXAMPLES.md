# 玩法示例

下面都是「单机 / 离线 / 自建房」场景。联机带反作弊时插件会拒绝按键。

## 通用循环

```text
1. game_window { action: "list" }                # 找到游戏窗口
2. game_window { action: "focus", title: "..." } # 切到前台
3. game_look {}                                   # 看画面
4. game_input { ... }                             # 做动作
5. 回到 3，直到完成
```

每一步只做一个明确动作，做完再看一眼画面。不要盲按一长串。

## Minecraft（单机）

```text
game_window { "action": "focus", "title": "Minecraft" }
game_look {}
game_input { "action": "key", "key": "w", "holdMs": 1200 }   // 往前走
game_input { "action": "key", "key": "space" }                // 跳
game_input { "action": "move", "x": 960, "y": 540 }           // 视角
game_input { "action": "click", "x": 960, "y": 540 }          // 挖/放
game_input { "action": "wheel", "delta": -120 }               // 换快捷栏
```

## 星露谷 / 慢节奏 2D 游戏

```text
game_window { "action": "focus", "title": "Stardew Valley" }
game_look {}
game_input { "action": "key", "key": "d", "holdMs": 500 }
game_input { "action": "key", "key": "e" }
```

2D 游戏通常只需要方向键 + 交互键，`game_look` 看 UI 就够了。

## 对话 / 菜单

```text
game_input { "action": "key", "key": "enter" }
game_input { "action": "key", "key": "esc" }
game_input { "action": "move", "x": 1200, "y": 700 }
game_input { "action": "click", "x": 1200, "y": 700 }
```

## 拖拽（地图、物品栏）

```text
game_input { "action": "drag", "x1": 400, "y1": 300, "x2": 900, "y2": 300 }
```

## 多显示器

`x` / `y` 是**虚拟屏幕**坐标，不是主显示器坐标。先 `game_look` 看分辨率，
再按截图里的相对位置换算。截图左上角是虚拟屏幕的 `(0,0)`。

## 不确定时

先 `game_guard`，再 `game_window list`，再 `game_look`。
看不清楚就再截一张，别猜。

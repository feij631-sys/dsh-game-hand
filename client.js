/**
 * dsh-game-hand —— 客户端半边：输入框工具条上一个小按钮
 *   「让大肥鱼接管你的电脑」 → 点一下出全屏蓝框，再点收起。
 *
 * 用的是 conversation.composer.dock 槽位（DSH 自带、自带空间的那种）。
 * 数据流：按钮 → 同源 fetch `/dsh-game/api/control?on=1|0` → 宿主 `lib/frame.js` 起/停 ps1。
 */
window.__ModuleLoader__.load({
  id: 'dsh-game-hand',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const S = {
      btn: {
        display: 'inline-flex', alignItems: 'center', gap: 6,
        height: 30, padding: '0 10px', borderRadius: 8,
        border: '1px solid rgba(40,140,255,.55)',
        background: 'rgba(20,40,80,.35)',
        color: 'var(--dsw-alias-label-primary)', fontSize: 12.5, cursor: 'pointer',
        whiteSpace: 'nowrap',
      },
      on: { border: '1px solid rgba(40,140,255,.95)', background: 'rgba(40,140,255,.28)' },
      dot: { width: 7, height: 7, borderRadius: 4, background: '#3b8cff', display: 'inline-block' },
    }

    function Takeover() {
      const [on, setOn] = React.useState(false)
      const [busy, setBusy] = React.useState(false)

      React.useEffect(() => {
        let alive = true
        fetch('/dsh-game/api/control')
          .then((r) => r.json())
          .then((j) => { if (alive && j && typeof j.running === 'boolean') setOn(j.running) })
          .catch(() => {})
        return () => { alive = false }
      }, [])

      const toggle = React.useCallback(async () => {
        if (busy) return
        setBusy(true)
        try {
          const r = await fetch('/dsh-game/api/control?on=' + (on ? '0' : '1'))
          const j = await r.json()
          setOn(!!j.running)
        } catch {
          /* 拿不到就保持原样 */
        } finally {
          setBusy(false)
        }
      }, [on, busy])

      return h('button', {
        type: 'button', onClick: toggle, title: on ? '点一下收起蓝框' : '点一下让大肥鱼接管这台电脑',
        style: Object.assign({}, S.btn, on ? S.on : null, busy ? { opacity: 0.6 } : null),
      }, on ? h('span', { style: S.dot }) : null, on ? '大肥鱼接管中 · 点这里收起' : '让大肥鱼接管你的电脑')
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
          name: 'conversation.composer.dock', id: 'dsh-game-hand-takeover', order: 5,
        }, Takeover))
      },
    }
  },
})

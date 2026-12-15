/**
 * 同源路由 `/dsh-game/api/control`：客户端按钮 → 起/停蓝框。
 *
 *   GET /dsh-game/api/control          → 查状态 { running }
 *   GET /dsh-game/api/control?on=1     → 开始接管
 *   GET /dsh-game/api/control?on=0     → 停止
 * @module dsh-game-hand/lib/control-route
 */
import { start, stop, status } from './frame.js'

function json(res, status_, body) {
  res.statusCode = status_
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.end(JSON.stringify(body))
}

/**
 * 把控制路由挂到宿主 webServer 上。
 * @param {object} ctx - plugin context。
 * @returns {void}
 */
export function registerControlRoute(ctx) {
  const server = ctx?.webServer
  if (!server || typeof server.register !== 'function') return
  const dispose = server.register({
    kind: 'exact',
    path: '/dsh-game/api/control',
    handler(req, res) {
      try {
        const url = new URL(req.url ?? '/', 'http://localhost')
        const on = url.searchParams.get('on')
        if (on === '1') return json(res, 200, start())
        if (on === '0') return json(res, 200, stop())
        return json(res, 200, status())
      } catch (error) {
        return json(res, 500, { running: false, error: String(error?.message ?? error) })
      }
    },
  })
  ctx.effect(() => () => { try { dispose?.() } catch {} })
}

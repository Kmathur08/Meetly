import { useEffect, useRef } from 'react'
import { nameOf } from './catalog'
import { approach, clampToZone, createTimeline, GOAL, KEEPER_RADIUS, PUCK_RADIUS, toRink, toScreen } from './rink'

// Brighter than the usual seat colours, so they stand out on the dark rink.
const COLORS = ['#ff4d6a', '#3d9bff', '#2fe08a', '#ffd23f']
const MARGIN = 3 // rink units around the edge, for the glowing goals
const SEND_EVERY = 33
const TRAIL = 12
const KEYS = {
  ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
  a: [-1, 0], d: [1, 0], w: [0, -1], s: [0, 1],
}
// The two ends of each seat's goal, and where its "OUT" and "-1" labels go, in server coordinates.
const GOALS = [
  { ends: [[GOAL[0], 100], [GOAL[1], 100]], label: [50, 86] },
  { ends: [[GOAL[0], 0], [GOAL[1], 0]], label: [50, 14] },
  { ends: [[0, GOAL[0]], [0, GOAL[1]]], label: [14, 50] },
  { ends: [[100, GOAL[0]], [100, GOAL[1]]], label: [86, 50] },
]
const FONT = '"Space Grotesk", sans-serif'

const isIn = (player) => Boolean(player) && !player.gone && player.lives > 0

function circle(ctx, x, y, radius) {
  ctx.beginPath()
  ctx.arc(x, y, radius, 0, Math.PI * 2)
}

function label(ctx, text, x, y, size, color) {
  ctx.font = `700 ${size}px ${FONT}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = color
  ctx.fillText(text, x, y)
}

function drawRink(ctx, board, view) {
  ctx.fillStyle = '#0a0d18'
  ctx.fillRect(-MARGIN, -MARGIN, 100 + MARGIN * 2, 100 + MARGIN * 2)
  ctx.fillStyle = '#151c2c'
  ctx.fillRect(0, 0, 100, 100)
  ctx.lineWidth = 0.3
  ctx.strokeStyle = 'rgba(255, 255, 255, .13)'
  circle(ctx, 50, 50, 12)
  ctx.stroke()
  ctx.lineWidth = 0.7
  ctx.strokeStyle = '#8b93a7'
  ctx.strokeRect(0, 0, 100, 100)

  GOALS.forEach(({ ends, label: at }, seat) => {
    const player = board.players[seat]
    if (isIn(player)) {
      const [from, to] = ends.map(([x, y]) => toScreen(view, x, y))
      ctx.save()
      // The crease in front of the goal, clipped to the rink.
      ctx.beginPath()
      ctx.rect(0, 0, 100, 100)
      ctx.clip()
      ctx.globalAlpha = 0.35
      ctx.lineWidth = 0.4
      ctx.strokeStyle = COLORS[seat]
      circle(ctx, (from[0] + to[0]) / 2, (from[1] + to[1]) / 2, 19)
      ctx.stroke()
      ctx.restore()

      ctx.save()
      ctx.strokeStyle = COLORS[seat]
      ctx.shadowColor = COLORS[seat]
      ctx.shadowBlur = 12
      ctx.lineWidth = 1.4
      ctx.beginPath()
      ctx.moveTo(...from)
      ctx.lineTo(...to)
      ctx.stroke()
      ctx.restore()
    } else if (player) {
      label(ctx, 'OUT', ...toScreen(view, ...at), 5, 'rgba(255, 255, 255, .45)')
    }
  })
}

function drawKeeper(ctx, [x, y], seat, player, mine) {
  ctx.save()
  ctx.shadowColor = COLORS[seat]
  ctx.shadowBlur = 14
  ctx.fillStyle = COLORS[seat]
  circle(ctx, x, y, KEEPER_RADIUS)
  ctx.fill()
  ctx.restore()
  ctx.fillStyle = '#e8ebf3'
  circle(ctx, x, y, KEEPER_RADIUS * 0.68)
  ctx.fill()
  // An initial as well as a colour, so nobody has to rely on telling colours apart.
  label(ctx, [...player.name.trim()][0]?.toUpperCase() || '?', x, y + 0.3, 4.6, '#1a2030')
  if (mine) {
    ctx.strokeStyle = '#fff'
    ctx.lineWidth = 0.5
    circle(ctx, x, y, KEEPER_RADIUS + 1)
    ctx.stroke()
  }
}

function drawPuck(ctx, x, y, owner, trail) {
  const color = COLORS[owner] || '#c9d2e6'
  trail.forEach(([tx, ty], i) => {
    ctx.globalAlpha = (i / trail.length) * 0.3
    ctx.fillStyle = color
    circle(ctx, tx, ty, PUCK_RADIUS * (0.5 + (i / trail.length) * 0.5))
    ctx.fill()
  })
  ctx.globalAlpha = 1
  ctx.save()
  ctx.shadowColor = color
  ctx.shadowBlur = 10
  ctx.fillStyle = color
  circle(ctx, x, y, PUCK_RADIUS)
  ctx.fill()
  ctx.restore()
  ctx.fillStyle = '#fff'
  circle(ctx, x, y, PUCK_RADIUS * 0.72)
  ctx.fill()
}

function drawBanner(ctx, big, small, color) {
  ctx.fillStyle = 'rgba(6, 8, 16, .72)'
  ctx.fillRect(0, 34, 100, 32)
  // Long names shrink to fit the rink.
  label(ctx, big, 50, 46, Math.min(13, 150 / Math.max(1, big.length)), color)
  label(ctx, small, 50, 58, 6, '#fff')
}

export default function KeeperBoard({ board, selfId, live }) {
  const canvasRef = useRef(null)
  const boardRef = useRef(board)
  const livesRef = useRef(board.players.map((player) => player.lives))
  const popsRef = useRef([])
  boardRef.current = board

  const { players } = board
  const mySeat = players.findIndex((player) => player.id === selfId && !player.gone)
  const playing = isIn(players[mySeat]) && !board.finished

  // A "-1" floats up by the goal whenever someone loses a life.
  useEffect(() => {
    players.forEach((player, seat) => {
      if (player.lives < livesRef.current[seat]) popsRef.current.push({ seat, at: performance.now() })
    })
    livesRef.current = players.map((player) => player.lives)
  }, [players])

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas.getContext('2d')
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    // People watching see the rink the way seat 0 does.
    const view = Math.max(0, mySeat)
    const timeline = createTimeline()
    timeline.push(boardRef.current.frame, performance.now())
    const unsubscribe = live.subscribe((frame) => timeline.push(frame, performance.now()))

    // Our own keeper is drawn straight from our input, so it never feels laggy.
    let mine = mySeat === -1 ? null : toScreen(view, ...boardRef.current.frame.keepers[mySeat])
    let target = mine
    const held = new Set()
    const trails = new Map()
    let sentAt = 0
    let changedAt = 0
    let last = performance.now()
    let raf = 0

    const canSteer = () => mine && !boardRef.current.finished && isIn(boardRef.current.players[mySeat])
    const aim = (point) => {
      target = clampToZone(point)
      changedAt = performance.now()
    }
    const onPointer = (event) => {
      if (!canSteer()) return
      const box = canvas.getBoundingClientRect()
      const scale = (100 + MARGIN * 2) / box.width
      aim([(event.clientX - box.left) * scale - MARGIN, (event.clientY - box.top) * scale - MARGIN])
    }
    const onPointerDown = (event) => {
      // Keep following the finger even when it slides off the rink.
      canvas.setPointerCapture(event.pointerId)
      onPointer(event)
    }
    const keyOf = (event) => (event.key.length === 1 ? event.key.toLowerCase() : event.key)
    const onKeyDown = (event) => {
      if (!KEYS[keyOf(event)] || event.ctrlKey || event.metaKey || event.altKey) return
      event.preventDefault()
      held.add(keyOf(event))
    }
    const onKeyUp = (event) => held.delete(keyOf(event))
    const onBlur = () => held.clear()

    const draw = (now) => {
      raf = requestAnimationFrame(draw)
      const seconds = Math.min(0.1, (now - last) / 1000)
      last = now
      const current = boardRef.current

      if (canSteer()) {
        if (held.size) {
          const [dx, dy] = [...held].reduce((sum, key) => [sum[0] + KEYS[key][0], sum[1] + KEYS[key][1]], [0, 0])
          aim([target[0] + dx * 90 * seconds, target[1] + dy * 90 * seconds])
        }
        mine = approach(mine, target, seconds)
        // Steering may be dropped on a poor connection, so repeat it briefly after each change and then now and again.
        const wait = now - changedAt < 300 ? SEND_EVERY : 500
        if (changedAt && now - sentAt >= wait) {
          sentAt = now
          live.send(toRink(view, ...target))
        }
      }

      const size = Math.round(canvas.clientWidth * (window.devicePixelRatio || 1))
      if (size === 0) return
      if (canvas.width !== size) {
        canvas.width = size
        canvas.height = size
      }
      const scale = size / (100 + MARGIN * 2)
      ctx.setTransform(scale, 0, 0, scale, MARGIN * scale, MARGIN * scale)
      drawRink(ctx, current, view)

      const frame = current.finished ? current.frame : timeline.at(now)
      const seen = new Set()
      for (const [id, x, y, owner] of frame.pucks) {
        const [sx, sy] = toScreen(view, x, y)
        seen.add(id)
        const trail = trails.get(id) || []
        drawPuck(ctx, sx, sy, owner, trail)
        if (calm) continue
        trail.push([sx, sy])
        if (trail.length > TRAIL) trail.shift()
        trails.set(id, trail)
      }
      for (const id of trails.keys()) if (!seen.has(id)) trails.delete(id)

      frame.keepers.forEach(([x, y], seat) => {
        if (!isIn(current.players[seat])) return
        const own = seat === mySeat
        drawKeeper(ctx, own && !current.finished ? mine : toScreen(view, x, y), seat, current.players[seat], own)
      })

      popsRef.current = popsRef.current.filter((pop) => now - pop.at < 900)
      for (const { seat, at } of popsRef.current) {
        if (!isIn(current.players[seat])) continue
        const age = Math.max(0, (now - at) / 900)
        const [x, y] = toScreen(view, ...GOALS[seat].label)
        ctx.globalAlpha = 1 - age
        label(ctx, '-1', x, y - (calm ? 0 : age * 6), 8, COLORS[seat])
        ctx.globalAlpha = 1
      }

      if (current.finished) {
        const seat = current.players.findIndex((player) => current.winners.includes(player.id))
        if (seat !== -1) drawBanner(ctx, current.players[seat].name, 'SURVIVES!', COLORS[seat])
      } else if (frame.count > 0) {
        label(ctx, String(frame.count), 50, 30, 16, '#fff')
      }
    }
    raf = requestAnimationFrame(draw)

    canvas.addEventListener('pointerdown', onPointerDown)
    canvas.addEventListener('pointermove', onPointer)
    canvas.addEventListener('keydown', onKeyDown)
    canvas.addEventListener('keyup', onKeyUp)
    canvas.addEventListener('blur', onBlur)
    return () => {
      cancelAnimationFrame(raf)
      unsubscribe()
      canvas.removeEventListener('pointerdown', onPointerDown)
      canvas.removeEventListener('pointermove', onPointer)
      canvas.removeEventListener('keydown', onKeyDown)
      canvas.removeEventListener('keyup', onKeyUp)
      canvas.removeEventListener('blur', onBlur)
    }
  }, [mySeat, live])

  return <div className="keeper">
    {playing && <p className="game-hint">
      You’re <b style={{ color: COLORS[mySeat] }}>{['red', 'blue', 'green', 'yellow'][mySeat]}</b>, at the bottom. Move over the rink to guard your goal, or click it and use the arrow keys.
    </p>}
    <div className="board-fit">
      <canvas ref={canvasRef} className={`keeper-rink${playing ? ' active' : ''}`} tabIndex={playing ? 0 : -1} role="application"
        aria-label="Last Keeper rink. Use the arrow keys to move your keeper." />
    </div>
    <ul className="game-scores">
      {players.map((player, seat) => <li key={player.id} className={isIn(player) ? '' : 'gone'}>
        <i style={{ background: COLORS[seat] }} />{nameOf(players, player.id, selfId)}
        <span className="keeper-lives" role="img" aria-label={`${player.lives} of ${board.lives} lives left`}>
          {Array.from({ length: board.lives }, (_, i) => <b key={i} className={i < player.lives ? 'full' : ''} />)}
        </span>
      </li>)}
    </ul>
  </div>
}

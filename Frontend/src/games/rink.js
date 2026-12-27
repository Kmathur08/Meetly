// Geometry and timing for Last Keeper, kept apart from the drawing so it can be unit tested.
// Units match Backend/src/games/lastKeeper.js: a 100 x 100 rink with (0, 0) at the top left.
export const KEEPER_RADIUS = 5.2
export const PUCK_RADIUS = 3
export const GOAL = [33, 67]
export const KEEPER_SPEED = 130

// Turns the rink so the given seat's goal is at the bottom of their own screen.
// Seats sit bottom, top, left, right.
export function toScreen(seat, x, y) {
  if (seat === 1) return [100 - x, 100 - y]
  if (seat === 2) return [y, 100 - x]
  if (seat === 3) return [100 - y, x]
  return [x, y]
}

// The reverse: a point on this player's screen back to server coordinates.
export function toRink(seat, x, y) {
  if (seat === 1) return [100 - x, 100 - y]
  if (seat === 2) return [100 - y, x]
  if (seat === 3) return [y, 100 - x]
  return [x, y]
}

// The keeper's zone as seen on screen, where your own goal is always at the bottom.
export const clampToZone = ([x, y]) => [Math.min(74, Math.max(26, x)), Math.min(94, Math.max(82, y))]

// Moves a point towards a target at the keeper's top speed.
export function approach([x, y], [tx, ty], seconds) {
  const distance = Math.hypot(tx - x, ty - y)
  const share = distance === 0 ? 0 : Math.min(1, (KEEPER_SPEED * seconds) / distance)
  return [x + (tx - x) * share, y + (ty - y) * share]
}

const DELAY = 90 // draw slightly in the past, so there is nearly always a next frame to move towards
const mix = (a, b, share) => a + (b - a) * share

// Smooths the server's 30 frames a second into fluid motion.
export function createTimeline() {
  let frames = []
  let offset = null

  const push = (frame, now) => {
    const newest = frames.at(-1)
    // Time running backwards means a new game started.
    if (newest && frame.t < newest.t) {
      frames = []
      offset = null
    }
    // Track the quickest delivery; late frames only nudge it, a long stall resets it.
    const late = now - frame.t
    offset = offset === null || late < offset || late - offset > 500 ? late : offset + (late - offset) * 0.02
    frames.push(frame)
    if (frames.length > 30) frames.shift()
  }

  const at = (now) => {
    if (frames.length === 0) return null
    const time = now - offset - DELAY
    const nextIndex = frames.findIndex((frame) => frame.t > time)
    if (nextIndex === -1) return frames.at(-1)
    if (nextIndex === 0) return frames[0]
    const from = frames[nextIndex - 1]
    const to = frames[nextIndex]
    const share = (time - from.t) / (to.t - from.t)
    return {
      ...from,
      keepers: from.keepers.map(([x, y], seat) => [mix(x, to.keepers[seat][0], share), mix(y, to.keepers[seat][1], share)]),
      pucks: from.pucks.map((puck) => {
        const [id, x, y, owner] = puck
        const next = to.pucks.find((other) => other[0] === id)
        return next ? [id, mix(x, next[1], share), mix(y, next[2], share), owner] : puck
      }),
    }
  }

  return { push, at }
}

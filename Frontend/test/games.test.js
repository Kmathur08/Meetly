import { test } from 'node:test'
import assert from 'node:assert/strict'
import { lineCells, statusText } from '../src/games/catalog.js'
import { approach, createTimeline, toRink, toScreen } from '../src/games/rink.js'

test('word search selections only follow straight lines', () => {
  assert.deepEqual(lineCells([0, 0], [0, 3]), [[0, 0], [0, 1], [0, 2], [0, 3]])
  assert.deepEqual(lineCells([3, 3], [1, 1]), [[3, 3], [2, 2], [1, 1]])
  assert.deepEqual(lineCells([2, 0], [0, 2]), [[2, 0], [1, 1], [0, 2]])
  assert.equal(lineCells([0, 0], [1, 2]), null)
})

test('the status line names whose turn it is and who won', () => {
  const players = [{ id: 'a', name: 'Asha' }, { id: 'b', name: 'Ben' }, { id: 'c', name: 'Chitra' }]
  const base = { players, winners: [], finished: false, current: 'a' }
  assert.equal(statusText(base, 'a'), 'Your turn')
  assert.equal(statusText(base, 'b'), 'Asha’s turn')
  assert.equal(statusText({ ...base, finished: true }, 'a'), 'It’s a draw.')
  assert.equal(statusText({ ...base, finished: true, winners: ['b'] }, 'b'), 'You win! 🎉')
  assert.equal(statusText({ ...base, finished: true, winners: ['a', 'b', 'c'] }, 'c'), 'Asha, Ben and You share the win!')
})

test('games with lives say whether you are still in', () => {
  const board = { players: [{ id: 'a', name: 'Asha', lives: 2 }, { id: 'b', name: 'Ben', lives: 0 }], winners: [], finished: false, current: null }
  assert.equal(statusText(board, 'a'), 'Guard your goal!')
  assert.equal(statusText(board, 'b'), 'You’re out! Who will survive?')
  assert.equal(statusText(board, 'watcher'), '')
})

test('last keeper: every player sees their own goal at the bottom', () => {
  const goals = [[50, 100], [50, 0], [0, 50], [100, 50]]
  goals.forEach(([x, y], seat) => {
    assert.deepEqual(toScreen(seat, x, y), [50, 100])
    assert.deepEqual(toRink(seat, ...toScreen(seat, 12, 34)), [12, 34])
  })
})

test('last keeper: a keeper moves no faster than its top speed', () => {
  assert.deepEqual(approach([50, 90], [60, 90], 1), [60, 90])
  assert.deepEqual(approach([0, 0], [100, 0], 0.1), [13, 0])
})

test('last keeper: motion is smoothed between frames, and a new game starts clean', () => {
  const timeline = createTimeline()
  const frame = (t, x, id = 1) => ({ t, count: 0, keepers: [[x, 90]], pucks: [[id, x, 50, -1]] })
  timeline.push(frame(0, 0), 1000)
  timeline.push(frame(100, 10), 1100)
  // 90 ms behind: at 1140 the game time shown is 50 ms.
  assert.equal(timeline.at(1140).pucks[0][1], 5)
  assert.equal(timeline.at(5000).pucks[0][1], 10)
  // A puck served again has a new id, so it doesn't slide across the rink.
  timeline.push(frame(200, 90, 2), 1200)
  assert.deepEqual(timeline.at(1240).pucks[0], [1, 10, 50, -1])
  timeline.push(frame(0, 40), 1300)
  assert.equal(timeline.at(1300).pucks[0][1], 40)
})

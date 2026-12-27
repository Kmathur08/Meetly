import {baseState, finish, publicState, seatOf} from "./turns.js";

// Last Keeper: a square air hockey rink with a goal on each side. Everyone guards their own goal at
// the same time; let in too many and you are out, your goal is walled up, and the last keeper wins.
// Unlike the other games this one runs in real time: the server calls tick() many times a second and
// players only say where they want their keeper to go, so nobody can fake a save.
// The rink is 100 x 100 units with (0, 0) at the top left. Speeds are in units per second.
export const LIVES = [3, 5, 7];
const DEFAULT_LIVES = 5;

export const KEEPER_RADIUS = 5.2;
export const PUCK_RADIUS = 3;
// The goal mouth runs between these two points along each side.
export const GOAL = [33, 67];
// How far a keeper may go along their side, and how far out from it. Tight enough that keepers never meet.
const ALONG = [26, 74];
const DEPTH = [KEEPER_RADIUS + 0.8, 18];

const KEEPER_SPEED = 130;
const PUCK_PACE = 42;
const PUCK_PACE_LIMIT = 75;
const PACE_GAIN = 0.3; // the game slowly speeds up, so it always comes to an end
const PUCK_TOP_SPEED = 110;

const START_WAIT = 3;
const SERVE_WAIT = 1;
const EXTRA_PUCK_EVERY = 10;
const MAX_STEP = 0.008;

// Seats in order: bottom, top, left, right, so two players face each other.
// `axis` is the direction out of the goal and `line` is where the goal line sits on it.
const SIDES = [
    {axis: "y", line: 100, out: Math.PI / 2},
    {axis: "y", line: 0, out: -Math.PI / 2},
    {axis: "x", line: 0, out: Math.PI},
    {axis: "x", line: 100, out: 0}
];

const clamp = (value, [min, max]) => Math.min(max, Math.max(min, value));
const round = (value) => Math.round(value * 10) / 10;

// Keeps a wished-for position inside the seat's own zone.
const inZone = (seat, x, y) => {
    const {axis, line} = SIDES[seat];
    const depth = line === 0 ? DEPTH : [100 - DEPTH[1], 100 - DEPTH[0]];
    return axis === "x" ? {x: clamp(x, depth), y: clamp(y, ALONG)} : {x: clamp(x, ALONG), y: clamp(y, depth)};
};

const isAlive = (player) => Boolean(player) && !player.gone && player.lives > 0;
const aliveSeats = (state) => state.players.map((_, seat) => seat).filter((seat) => isAlive(state.players[seat]));

// A new id each time, so screens don't draw a puck sliding from the goal back to the middle.
const addPuck = (state, wait) => {
    state.pucks.push({id: state.nextPuckId, x: 50, y: 50, vx: 0, vy: 0, wait, owner: -1});
    state.nextPuckId += 1;
};

const pace = (state) => Math.min(PUCK_PACE_LIMIT, PUCK_PACE + state.time * PACE_GAIN);

const setSpeed = (puck, speed) => {
    const now = Math.hypot(puck.vx, puck.vy) || 1;
    puck.vx *= speed / now;
    puck.vy *= speed / now;
};

// Sends a waiting puck towards someone still in the game.
const serve = (state, puck) => {
    const seats = aliveSeats(state);
    const seat = seats[Math.floor(state.random() * seats.length)];
    const angle = SIDES[seat].out + (state.random() - 0.5) * 1.2;
    puck.vx = Math.cos(angle) * pace(state);
    puck.vy = Math.sin(angle) * pace(state);
};

const moveKeeper = (keeper, dt) => {
    const dx = keeper.tx - keeper.x;
    const dy = keeper.ty - keeper.y;
    const distance = Math.hypot(dx, dy);
    const share = distance === 0 ? 0 : Math.min(1, KEEPER_SPEED * dt / distance);
    keeper.x += dx * share;
    keeper.y += dy * share;
    keeper.vx = dx * share / dt;
    keeper.vy = dy * share / dt;
};

const hitKeeper = (state, puck, seat) => {
    const keeper = state.keepers[seat];
    const reach = KEEPER_RADIUS + PUCK_RADIUS;
    const distance = Math.hypot(puck.x - keeper.x, puck.y - keeper.y);
    if(distance >= reach) return;
    const nx = distance === 0 ? 1 : (puck.x - keeper.x) / distance;
    const ny = distance === 0 ? 0 : (puck.y - keeper.y) / distance;
    puck.x = keeper.x + nx * reach;
    puck.y = keeper.y + ny * reach;
    puck.owner = seat;
    // Bounce relative to the keeper, so swinging into the puck sends it off faster.
    const closing = (puck.vx - keeper.vx) * nx + (puck.vy - keeper.vy) * ny;
    if(closing >= 0) return;
    puck.vx -= 2 * closing * nx;
    puck.vy -= 2 * closing * ny;
    setSpeed(puck, clamp(Math.hypot(puck.vx, puck.vy), [pace(state) * 0.8, PUCK_TOP_SPEED]));
};

// Bounces the puck off the four sides. Returns the seat that let it in, or -1.
const hitSides = (state, puck) => {
    for(const [seat, {axis, line}] of SIDES.entries()) {
        const across = axis === "x" ? "y" : "x";
        const inward = line === 0 ? 1 : -1;
        const depth = (puck[axis] - line) * inward;
        // Empty seats and players who are out have a wall instead of a goal.
        if(isAlive(state.players[seat]) && puck[across] > GOAL[0] && puck[across] < GOAL[1]) {
            if(depth < 0) return seat;
            continue;
        }
        if(depth >= PUCK_RADIUS) continue;
        puck[axis] = line + PUCK_RADIUS * inward;
        const speedKey = `v${axis}`;
        if(puck[speedKey] * inward < 0) {
            puck[speedKey] *= -1;
            // A touch of randomness, so a puck can't bounce between two walls forever.
            puck[`v${across}`] += (state.random() - 0.5) * 12;
        }
    }
    return -1;
};

const endIfDecided = (state, reason) => {
    const alive = aliveSeats(state);
    if(alive.length <= 1) finish(state, alive.map((seat) => state.players[seat].id), reason);
};

const concede = (state, puck, seat) => {
    const player = state.players[seat];
    player.lives -= 1;
    state.pucks = state.pucks.filter((other) => other !== puck);
    if(player.lives === 0) endIfDecided(state, `${player.name} was the last one knocked out.`);
    if(!state.finished) addPuck(state, SERVE_WAIT);
};

// Returns true when someone let in a goal.
const step = (state, dt) => {
    let scored = false;
    state.time += dt;
    for(const seat of aliveSeats(state)) moveKeeper(state.keepers[seat], dt);

    const playTime = state.time - START_WAIT;
    if(state.pucks.length < state.maxPucks && playTime >= state.pucks.length * EXTRA_PUCK_EVERY) addPuck(state, SERVE_WAIT);

    for(const puck of [...state.pucks]) {
        if(puck.wait > 0) {
            puck.wait -= dt;
            if(puck.wait <= 0) serve(state, puck);
            continue;
        }
        const speed = Math.hypot(puck.vx, puck.vy);
        setSpeed(puck, speed + (pace(state) - speed) * 0.6 * dt);
        puck.x += puck.vx * dt;
        puck.y += puck.vy * dt;
        for(const seat of aliveSeats(state)) hitKeeper(state, puck, seat);
        const seat = hitSides(state, puck);
        if(seat === -1) continue;
        concede(state, puck, seat);
        scored = true;
        if(state.finished) break;
    }
    return scored;
};

// The moving parts only, kept small because it is sent many times a second.
const frame = (state) => ({
    t: Math.round(state.time * 1000),
    // Seconds until the first puck is served; 0 once play is under way.
    count: Math.max(0, Math.ceil(START_WAIT - state.time)),
    keepers: state.keepers.map(({x, y}) => [round(x), round(y)]),
    pucks: state.pucks.map(({id, x, y, owner}) => [id, round(x), round(y), owner])
});

export const lastKeeper = {
    id: "last-keeper",
    name: "Last Keeper",
    minPlayers: 2,
    maxPlayers: 4,
    // Marks this as a real-time game: how often tick() should be called.
    tickMs: 33,

    normalizeOptions(options) {
        return {lives: LIVES.includes(options?.lives) ? options.lives : DEFAULT_LIVES};
    },

    create(participants, options, random = Math.random) {
        const {lives} = this.normalizeOptions(options);
        const base = baseState(participants);
        base.players.forEach((player) => {
            player.lives = lives;
        });
        const state = {
            ...base,
            random,
            lives,
            time: 0,
            keepers: participants.map((_, seat) => {
                const {x, y} = inZone(seat, 50, 50);
                const home = SIDES[seat].axis === "x" ? {x: SIDES[seat].line === 0 ? 10 : 90, y} : {x, y: SIDES[seat].line === 0 ? 10 : 90};
                return {...home, tx: home.x, ty: home.y, vx: 0, vy: 0};
            }),
            pucks: [],
            nextPuckId: 1,
            maxPucks: Math.min(4, participants.length + 1)
        };
        addPuck(state, START_WAIT);
        return state;
    },

    // Everyone plays at once, so there are no turns to take.
    move() {
        return {ok: false, error: "Drag inside the rink to move your keeper."};
    },

    // Where a player wants their keeper. Ignored from people watching or knocked out.
    input(state, playerId, target) {
        const seat = seatOf(state, playerId);
        if(state.finished || seat === -1 || !isAlive(state.players[seat])) return;
        if(!Array.isArray(target) || !Number.isFinite(target[0]) || !Number.isFinite(target[1])) return;
        const {x, y} = inZone(seat, target[0], target[1]);
        state.keepers[seat].tx = x;
        state.keepers[seat].ty = y;
    },

    // Moves the game on by `ms`. Returns true when lives changed and everyone needs the full state.
    tick(state, ms) {
        const steps = Math.ceil(ms / 1000 / MAX_STEP);
        let changed = false;
        for(let i = 0; i < steps && !state.finished; i += 1) {
            changed = step(state, ms / 1000 / steps) || changed;
        }
        return changed;
    },

    frame,

    view(state) {
        return {
            ...publicState(state),
            current: null,
            players: state.players.map(({id, name, gone, lives}) => ({id, name, gone, lives})),
            lives: state.lives,
            frame: frame(state)
        };
    },

    removePlayer(state, playerId) {
        const seat = seatOf(state, playerId);
        if(seat === -1 || state.finished) return;
        state.players[seat].gone = true;
        endIfDecided(state, `${state.players[seat].name} left the game.`);
    }
};

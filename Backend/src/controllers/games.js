import {GAMES} from "../games/index.js";

// One game per room. A game goes lobby -> playing -> finished. Whoever opens it is the host:
// they start it, can end it early, and the role passes on if they leave.
// Kept free of socket.io so it can be unit tested.
// onResult(roomCode, players, winnerUserIds) is called once for every game that is played to the end.
export const createGameRegistry = ({random = Math.random, onResult = () => {}} = {}) => {
    const sessions = new Map();

    const fail = (error) => ({ok: false, error});
    // Players carry their account id (falling back to the connection id) so results follow the person.
    const seat = (participant) => ({id: participant.id, name: participant.name, userId: participant.userId ?? participant.id});

    const open = (roomCode, host, type, options) => {
        const game = GAMES[type];
        if(!game) return fail("That game doesn't exist.");
        const current = sessions.get(roomCode);
        if(current && current.phase !== "finished") return fail("Finish the current game first.");

        sessions.set(roomCode, {
            type,
            options: game.normalizeOptions ? game.normalizeOptions(options) : {},
            phase: "lobby",
            hostId: host.id,
            players: [seat(host)],
            state: null
        });
        return {ok: true};
    };

    const join = (roomCode, participant) => {
        const session = sessions.get(roomCode);
        if(!session || session.phase !== "lobby") return fail("There's no game waiting for players.");
        if(session.players.some((player) => player.id === participant.id)) return {ok: true};
        if(session.players.length >= GAMES[session.type].maxPlayers) return fail("This game is full.");
        session.players.push(seat(participant));
        return {ok: true};
    };

    const dropPlayer = (roomCode, session, playerId) => {
        session.players = session.players.filter((player) => player.id !== playerId);
        if(session.hostId === playerId) session.hostId = session.players[0]?.id ?? null;
        if(session.phase === "lobby" && session.players.length === 0) sessions.delete(roomCode);
    };

    const leave = (roomCode, playerId) => {
        const session = sessions.get(roomCode);
        if(!session || session.phase !== "lobby") return fail("You can only step out before the game starts.");
        if(!session.players.some((player) => player.id === playerId)) return fail("You haven't joined this game.");
        dropPlayer(roomCode, session, playerId);
        return {ok: true};
    };

    const start = (roomCode, playerId) => {
        const session = sessions.get(roomCode);
        if(!session || session.phase !== "lobby") return fail("There's no game waiting to start.");
        if(session.hostId !== playerId) return fail("Only the host can start the game.");
        const game = GAMES[session.type];
        if(session.players.length < game.minPlayers) return fail(`${game.name} needs at least ${game.minPlayers} players.`);

        session.state = game.create(session.players, session.options, random);
        session.phase = "playing";
        return {ok: true};
    };

    // Records the result once a game has been played to the end.
    const settle = (roomCode, session) => {
        if(!session.state.finished) return;
        session.phase = "finished";
        const userIdOf = (id) => session.players.find((player) => player.id === id)?.userId;
        onResult(roomCode, session.players, session.state.winners.map(userIdOf).filter(Boolean));
    };

    const move = (roomCode, playerId, payload) => {
        const session = sessions.get(roomCode);
        if(!session || session.phase !== "playing") return fail("No game is being played.");
        const result = GAMES[session.type].move(session.state, playerId, payload);
        settle(roomCode, session);
        return result;
    };

    // Real-time games only (the ones with a tickMs). How often to call tick, or null when nothing is running.
    const tickMs = (roomCode) => {
        const session = sessions.get(roomCode);
        return session?.phase === "playing" ? GAMES[session.type].tickMs ?? null : null;
    };

    // Steady steering from a player, such as where their keeper should be. Never fails, just ignored.
    const input = (roomCode, playerId, payload) => {
        if(tickMs(roomCode) === null) return;
        const session = sessions.get(roomCode);
        GAMES[session.type].input(session.state, playerId, payload);
    };

    // Moves a real-time game on. `changed` means everyone needs the full state, not just the frame.
    const tick = (roomCode, ms) => {
        if(tickMs(roomCode) === null) return null;
        const session = sessions.get(roomCode);
        const game = GAMES[session.type];
        const changed = game.tick(session.state, ms);
        settle(roomCode, session);
        return {frame: game.frame(session.state), changed};
    };

    // The host can call off a lobby or a running game. A finished game can be closed by anyone.
    const close = (roomCode, playerId) => {
        const session = sessions.get(roomCode);
        if(!session) return fail("There's no game to close.");
        if(session.phase !== "finished" && session.hostId !== playerId) return fail("Only the host can end the game.");
        sessions.delete(roomCode);
        return {ok: true};
    };

    // After a game ends, anyone can set up the same game again; those still around stay signed up.
    const rematch = (roomCode, participant) => {
        const session = sessions.get(roomCode);
        if(!session || session.phase !== "finished") return fail("The game isn't over yet.");
        const players = session.players.some((player) => player.id === participant.id)
            ? session.players
            : [seat(participant), ...session.players];
        sessions.set(roomCode, {
            ...session,
            phase: "lobby",
            hostId: participant.id,
            players: players.slice(0, GAMES[session.type].maxPlayers),
            state: null
        });
        return {ok: true};
    };

    // Returns true when the game changed and everyone should get the new state.
    const memberLeft = (roomCode, playerId) => {
        const session = sessions.get(roomCode);
        if(!session) return false;
        const wasPlayer = session.players.some((player) => player.id === playerId);
        if(!wasPlayer && session.hostId !== playerId) return false;

        dropPlayer(roomCode, session, playerId);
        if(session.phase === "playing") {
            GAMES[session.type].removePlayer(session.state, playerId);
            if(session.state.finished) session.phase = "finished";
        }
        return true;
    };

    const view = (roomCode, viewerId) => {
        const session = sessions.get(roomCode);
        if(!session) return null;
        const game = GAMES[session.type];
        return {
            type: session.type,
            name: game.name,
            phase: session.phase,
            hostId: session.hostId,
            players: session.players.map(({id, name}) => ({id, name})),
            options: session.options,
            minPlayers: game.minPlayers,
            maxPlayers: game.maxPlayers,
            board: session.state ? game.view(session.state, viewerId) : null
        };
    };

    const remove = (roomCode) => sessions.delete(roomCode);

    return {open, join, leave, start, move, input, tick, tickMs, close, rematch, memberLeft, view, remove};
};

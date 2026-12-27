import { Server } from "socket.io";
import {isAllowedOrigin} from "../config/env.js";
import {findSession} from "../middleware/auth.js";
import {isValidRoomCode} from "../utils/validate.js";
import {createGameRegistry} from "./games.js";
import {createRoomRegistry} from "./rooms.js";
import {createScoreboard} from "./scoreboard.js";

const MAX_CHAT_LENGTH = 500;
// A dropped connection (a Wi-Fi blip, a phone switching networks) gets this long to come back
// before the person is taken out of the room. The video itself is peer to peer and keeps flowing.
const RECONNECT_GRACE_MS = 30000;

// Allows at most `limit` calls per `windowMs` for one connection.
const createLimiter = (limit, windowMs) => {
    let windowStart = 0;
    let count = 0;
    return () => {
        const now = Date.now();
        if(now - windowStart > windowMs) {
            windowStart = now;
            count = 0;
        }
        count += 1;
        return count <= limit;
    };
};

const connectToSocket = (server) => {
    const io = new Server(server, {
        cors: {
            origin: (origin, callback) => callback(null, isAllowedOrigin(origin)),
            methods: ["GET", "POST"]
        },
        maxHttpBufferSize: 64 * 1024,
        // A client that reconnects within the grace period gets the same socket id, rooms and any
        // events it missed, so the call carries on instead of everyone renegotiating from scratch.
        connectionStateRecovery: {maxDisconnectionDuration: RECONNECT_GRACE_MS, skipMiddlewares: false}
    });
    // Sockets that dropped and may still come back, so their room seat is held for them.
    const pendingLeaves = new Map();
    // A socket that dropped is gone from io.sockets, so remember whose it was.
    const pendingUsers = new Map();
    // Dropped sockets whose seat another tab took over while they were away.
    const replacedWhileAway = new Set();
    const rooms = createRoomRegistry();
    const scores = createScoreboard();
    const games = createGameRegistry({onResult: scores.record});

    // Account ids of the people in a room (members are tracked by connection).
    // Someone who dropped and may come back still counts as here.
    const userIdOf = (socketId) => io.sockets.sockets.get(socketId)?.data.user?.id ?? pendingUsers.get(socketId);
    const presentUsers = (roomCode) => rooms.peersOf(roomCode).map((member) => userIdOf(member.id)).filter(Boolean);
    const scoreView = (roomCode, socketId) => scores.view(roomCode, userIdOf(socketId), presentUsers(roomCode));

    // Every member gets their own view: a Bingo card, for example, is only sent to its owner,
    // and the scoreboard marks which row is theirs.
    const broadcastGame = (roomCode) => {
        for(const member of rooms.peersOf(roomCode)) {
            io.to(member.id).emit("game-state", games.view(roomCode, member.id));
            io.to(member.id).emit("scoreboard", scoreView(roomCode, member.id));
        }
    };
    const broadcastScores = (roomCode) => {
        for(const member of rooms.peersOf(roomCode)) io.to(member.id).emit("scoreboard", scoreView(roomCode, member.id));
    };

    // Real-time games: one timer per room while such a game is being played. Positions go out as small
    // "game-frame" events that may be dropped on a slow connection; the next one replaces them anyway.
    const gameLoops = new Map();
    const runGameLoop = (roomCode) => {
        const every = games.tickMs(roomCode);
        if(every === null || gameLoops.has(roomCode)) return;
        let last = performance.now();
        const timer = setInterval(() => {
            const now = performance.now();
            // After a stall, carry on from where play was rather than jumping ahead.
            const elapsed = Math.min(now - last, 100);
            last = now;
            let result = null;
            try {
                result = games.tick(roomCode, elapsed);
            } catch(err) {
                // An error in a timer would take the whole server down, so end just this game.
                console.error("Game loop failed", err);
                games.remove(roomCode);
                broadcastGame(roomCode);
            }
            if(!result) {
                clearInterval(timer);
                gameLoops.delete(roomCode);
                return;
            }
            io.to(roomCode).volatile.emit("game-frame", result.frame);
            if(result.changed) broadcastGame(roomCode);
        }, every);
        gameLoops.set(roomCode, timer);
    };

    io.use(async (socket, next) => {
        try {
            const session = await findSession(socket.handshake.auth?.token);
            if(!session) return next(new Error("unauthorized"));
            socket.data.user = {id: session.user._id.toString(), name: session.user.name};
            socket.data.sessionId = session._id.toString();
            next();
        } catch {
            next(new Error("unauthorized"));
        }
    });

    const leaveCurrentRoom = (socket) => {
        const left = rooms.leave(socket.id);
        if(!left) return;
        socket.leave(left.roomCode);
        socket.to(left.roomCode).emit("peer-left", socket.id);
        if(left.empty) {
            games.remove(left.roomCode);
            scores.remove(left.roomCode);
            return;
        }
        // Their pending reset vote goes; who is "here" changes for everyone either way.
        scores.memberLeft(left.roomCode, socket.data.user.id, presentUsers(left.roomCode));
        if(games.memberLeft(left.roomCode, socket.id)) broadcastGame(left.roomCode);
        else broadcastScores(left.roomCode);
    };

    const userIdOfPending = (socketId) => pendingUsers.get(socketId);
    const leaveById = (socketId) => {
        const userId = pendingUsers.get(socketId);
        pendingUsers.delete(socketId);
        const left = rooms.leave(socketId);
        if(!left) return;
        io.to(left.roomCode).emit("peer-left", socketId);
        if(left.empty) {
            games.remove(left.roomCode);
            scores.remove(left.roomCode);
            return;
        }
        scores.memberLeft(left.roomCode, userId, presentUsers(left.roomCode));
        if(games.memberLeft(left.roomCode, socketId)) broadcastGame(left.roomCode);
        else broadcastScores(left.roomCode);
    };

    io.on("connection", (socket) => {
        // Back within the grace period: keep the seat and carry on where we left off.
        if(socket.recovered && pendingLeaves.has(socket.id)) {
            clearTimeout(pendingLeaves.get(socket.id));
            pendingLeaves.delete(socket.id);
            pendingUsers.delete(socket.id);
        } else if(socket.recovered && replacedWhileAway.delete(socket.id)) {
            socket.emit("replaced");
        } else if(socket.recovered) {
            // The seat was given up while we were away (the grace period ran out): join again.
            socket.emit("rejoin");
        }
        const reply = (ack, payload) => typeof ack === "function" && ack(payload);
        const chatAllowed = createLimiter(10, 10000);
        const gameAllowed = createLimiter(30, 5000);
        const inputAllowed = createLimiter(60, 1000);
        const self = () => ({id: socket.id, name: socket.data.user.name, userId: socket.data.user.id});

        socket.on("join-room", (roomCode, ack) => {
            if(!isValidRoomCode(roomCode)) return reply(ack, {ok: false, error: "That meeting code isn't valid."});

            // Switching rooms on the same connection must tell the old room we left.
            leaveCurrentRoom(socket);

            // One seat per account per room: a second tab or device takes over from the first, so the
            // same person never appears twice (or wins twice on the scoreboard).
            for(const member of rooms.peersOf(roomCode)) {
                const other = io.sockets.sockets.get(member.id);
                if(other?.data.user?.id !== socket.data.user.id) continue;
                leaveCurrentRoom(other);
                other.emit("replaced");
            }
            for(const [socketId, timer] of pendingLeaves) {
                if(rooms.roomOf(socketId) !== roomCode || userIdOfPending(socketId) !== socket.data.user.id) continue;
                clearTimeout(timer);
                pendingLeaves.delete(socketId);
                leaveById(socketId);
                replacedWhileAway.add(socketId);
                // Forget it once it can no longer come back.
                setTimeout(() => replacedWhileAway.delete(socketId), RECONNECT_GRACE_MS).unref?.();
            }

            const participant = {id: socket.id, name: socket.data.user.name};
            const result = rooms.join(roomCode, participant);
            if(!result.ok) return reply(ack, {ok: false, error: result.error});

            socket.join(roomCode);
            socket.to(roomCode).emit("peer-joined", participant);
            reply(ack, {ok: true, self: participant, peers: result.peers, messages: result.messages, game: games.view(roomCode, socket.id), scoreboard: scoreView(roomCode, socket.id)});
            // Someone back on the scoreboard changes who still has to agree to a reset.
            broadcastScores(roomCode);
        });

        socket.on("signal", (toId, signalMessage) => {
            // Only relay between people in the same room, so a socket can't message arbitrary users.
            if(typeof toId !== "string" || !rooms.sameRoom(socket.id, toId)) return;
            io.to(toId).emit("signal", socket.id, signalMessage);
        });

        socket.on("chat-message", (rawText) => {
            const roomCode = rooms.roomOf(socket.id);
            if(roomCode === undefined || typeof rawText !== "string" || !chatAllowed()) return;

            const text = rawText.trim().slice(0, MAX_CHAT_LENGTH);
            if(!text) return;

            const message = {from: socket.id, sender: socket.data.user.name, text, at: Date.now()};
            rooms.addMessage(roomCode, message);
            io.to(roomCode).emit("chat-message", message);
        });

        socket.on("media-state", (state) => {
            const roomCode = rooms.roomOf(socket.id);
            if(roomCode === undefined || typeof state !== "object" || state === null) return;
            socket.to(roomCode).emit("peer-media", socket.id, {
                audio: Boolean(state.audio),
                video: Boolean(state.video),
                screen: Boolean(state.screen)
            });
        });

        // Game actions all reply through the ack, and on success everyone in the room gets the new state.
        const onGameAction = (event, handler) => socket.on(event, (...args) => {
            const ack = typeof args.at(-1) === "function" ? args.pop() : null;
            const roomCode = rooms.roomOf(socket.id);
            if(roomCode === undefined) return reply(ack, {ok: false, error: "Join the room first."});
            if(!gameAllowed()) return reply(ack, {ok: false, error: "Slow down a little."});
            let result;
            try {
                result = handler(roomCode, ...args);
            } catch(err) {
                console.error(`Game action ${event} failed`, err);
                result = {ok: false, error: "Something went wrong with the game."};
            }
            if(result.ok) {
                broadcastGame(roomCode);
                runGameLoop(roomCode);
            }
            reply(ack, result);
        });

        // Steering for real-time games: sent often, so there is no reply and no broadcast.
        socket.on("game-input", (payload) => {
            const roomCode = rooms.roomOf(socket.id);
            if(roomCode !== undefined && inputAllowed()) games.input(roomCode, socket.id, payload);
        });

        onGameAction("game-open", (roomCode, type, options) => games.open(roomCode, self(), type, options));
        onGameAction("game-join", (roomCode) => games.join(roomCode, self()));
        onGameAction("game-leave", (roomCode) => games.leave(roomCode, socket.id));
        onGameAction("game-start", (roomCode) => games.start(roomCode, socket.id));
        onGameAction("game-move", (roomCode, move) => games.move(roomCode, socket.id, move));
        onGameAction("game-close", (roomCode) => {
            const before = games.view(roomCode, socket.id);
            const result = games.close(roomCode, socket.id);
            // Tell the others why their board vanished; closing a finished game needs no explanation.
            if(result.ok && before?.phase !== "finished") socket.to(roomCode).emit("game-ended", {by: socket.data.user.name, name: before?.name});
            return result;
        });
        onGameAction("game-rematch", (roomCode) => games.rematch(roomCode, self()));
        // Ask for (true) or take back (false) a reset of the room's win tally; it resets once everyone here agrees.
        onGameAction("scores-reset", (roomCode, agree) => scores.vote(roomCode, socket.data.user.id, agree === true, presentUsers(roomCode)));

        socket.on("leave-room", () => leaveCurrentRoom(socket));

        socket.on("disconnect", (reason) => {
            // Leaving on purpose, or signed out by the server: no point holding the seat.
            if(reason === "client namespace disconnect" || reason === "server namespace disconnect" || !rooms.roomOf(socket.id)) {
                leaveCurrentRoom(socket);
                return;
            }
            pendingUsers.set(socket.id, socket.data.user.id);
            pendingLeaves.set(socket.id, setTimeout(() => {
                pendingLeaves.delete(socket.id);
                leaveById(socket.id);
            }, RECONNECT_GRACE_MS));
        });
    });

    // Signing out ends that session everywhere: every tab using it leaves its meeting at once.
    io.endSession = (sessionId) => {
        for(const socket of io.sockets.sockets.values()) {
            if(socket.data.sessionId !== sessionId) continue;
            socket.emit("signed-out");
            socket.disconnect(true);
        }
    };

    return io;
}
export default connectToSocket;

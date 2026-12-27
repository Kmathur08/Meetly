import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api, clearToken } from '../lib/api'
import { connectSocket } from '../lib/socket'

const FALLBACK_ICE = [{ urls: ['stun:stun.l.google.com:19302'] }]

// Joins a room and keeps one RTCPeerConnection per other participant (a full mesh).
// Negotiation follows the "perfect negotiation" pattern, so both sides can renegotiate without glare.
export default function useMeeting({ roomCode, localStream, enabled, mediaState }) {
  const socketRef = useRef(null)
  const connectionsRef = useRef(new Map())
  const localStreamRef = useRef(localStream)
  const screenTrackRef = useRef(null)
  const mediaStateRef = useRef(mediaState)
  const frameListenersRef = useRef(new Set())
  const [selfId, setSelfId] = useState(null)
  const [peers, setPeers] = useState({})
  const [messages, setMessages] = useState([])
  const [game, setGame] = useState(null)
  // Wins per person in this room across games; null until someone finishes a game.
  const [scoreboard, setScoreboard] = useState(null)
  // Set when another player ends a game early, so the room can say why the board went away.
  const [gameEnded, setGameEnded] = useState(null)
  const [status, setStatus] = useState('idle')
  const [error, setError] = useState('')

  localStreamRef.current = localStream
  mediaStateRef.current = mediaState

  const updatePeer = useCallback((id, patch) => {
    setPeers((current) => current[id] ? { ...current, [id]: { ...current[id], ...patch } } : current)
  }, [])

  // Sends our current audio and video (the screen while sharing, otherwise the camera) to one peer.
  // replaceTrack swaps media without renegotiating; addTrack is only needed the first time a kind appears.
  const attachLocalTracks = useCallback((entry) => {
    if (!entry.canSend) return
    const stream = localStreamRef.current
    const outgoing = {
      audio: stream?.getAudioTracks()[0] || null,
      video: screenTrackRef.current || stream?.getVideoTracks()[0] || null,
    }
    for (const kind of ['audio', 'video']) {
      const track = outgoing[kind]
      const sender = entry.senders[kind]
      if (!sender && track) entry.senders[kind] = entry.pc.addTrack(track)
      else if (sender && sender.track !== track) sender.replaceTrack(track).catch(() => {})
    }
  }, [])

  const removePeer = useCallback((id) => {
    connectionsRef.current.get(id)?.pc.close()
    connectionsRef.current.delete(id)
    setPeers((current) => {
      const { [id]: _removed, ...rest } = current
      return rest
    })
  }, [])

  useEffect(() => {
    if (!enabled) return undefined

    let cancelled = false
    // True once the server has let us into the room on this connection.
    let inRoom = false
    let iceServers = FALLBACK_ICE
    const socket = connectSocket()
    socketRef.current = socket
    const connections = connectionsRef.current

    const sendSignal = (to, payload) => socket.emit('signal', to, payload)

    const createConnection = (peer, polite) => {
      const pc = new RTCPeerConnection({ iceServers })
      const remoteStream = new MediaStream()
      // Existing members wait for the newcomer's offer before adding tracks. If both sides offered at once,
      // Chrome's rollback on the polite side can leave it without ICE candidates and the call never connects.
      const entry = { pc, polite, makingOffer: false, ignoreOffer: false, senders: {}, canSend: !polite, queue: Promise.resolve() }
      connections.set(peer.id, entry)
      setPeers((current) => ({ ...current, [peer.id]: { id: peer.id, name: peer.name, stream: remoteStream, media: { audio: true, video: true, screen: false }, connection: 'connecting' } }))

      attachLocalTracks(entry)

      pc.ontrack = ({ track }) => {
        remoteStream.addTrack(track)
        // A new MediaStream reference makes React hand the updated tracks to the <video> element.
        updatePeer(peer.id, { stream: new MediaStream(remoteStream.getTracks()) })
        track.onended = () => remoteStream.removeTrack(track)
      }
      pc.onicecandidate = ({ candidate }) => candidate && sendSignal(peer.id, { candidate })
      pc.onconnectionstatechange = () => {
        updatePeer(peer.id, { connection: pc.connectionState })
        // A network change (Wi-Fi to mobile data, say) breaks the ICE path; restarting finds a new one.
        if (pc.connectionState === 'failed') pc.restartIce()
      }
      pc.onnegotiationneeded = async () => {
        try {
          entry.makingOffer = true
          await pc.setLocalDescription()
          sendSignal(peer.id, { description: pc.localDescription })
        } catch (err) {
          console.error('Negotiation failed', err)
        } finally {
          entry.makingOffer = false
        }
      }
      return entry
    }

    const processSignal = async (fromId, entry, { description, candidate } = {}) => {
      const { pc } = entry
      try {
        if (description) {
          const collision = description.type === 'offer' && (entry.makingOffer || pc.signalingState !== 'stable')
          entry.ignoreOffer = !entry.polite && collision
          if (entry.ignoreOffer) return
          await pc.setRemoteDescription(description)
          if (description.type === 'offer') {
            if (!entry.canSend) {
              entry.canSend = true
              // addTrack now reuses the transceivers from the offer, so the answer already carries our media.
              attachLocalTracks(entry)
            }
            await pc.setLocalDescription()
            sendSignal(fromId, { description: pc.localDescription })
          }
        } else if (candidate) {
          try {
            await pc.addIceCandidate(candidate)
          } catch (err) {
            if (!entry.ignoreOffer) throw err
          }
        }
      } catch (err) {
        console.error('Signal handling failed', err)
      }
    }

    // Handle each peer's signals strictly in order; a candidate must not race ahead of its description.
    const handleSignal = (fromId, payload) => {
      const entry = connections.get(fromId)
      if (!entry) return
      entry.queue = entry.queue.then(() => processSignal(fromId, entry, payload))
    }

    const closeAll = () => {
      connections.forEach(({ pc }) => pc.close())
      connections.clear()
      setPeers({})
      setGame(null)
      setScoreboard(null)
    }

    const join = () => {
      setStatus('joining')
      socket.emit('join-room', roomCode, (reply) => {
        if (cancelled) return
        if (!reply?.ok) {
          setStatus('error')
          setError(reply?.error || 'Could not join this room.')
          return
        }
        inRoom = true
        setSelfId(reply.self.id)
        setMessages(reply.messages)
        setGame(reply.game || null)
        setScoreboard(reply.scoreboard || null)
        // The newcomer is the impolite side, so existing members yield if both offer at once.
        reply.peers.forEach((peer) => createConnection(peer, false))
        socket.emit('media-state', mediaStateRef.current)
        setStatus('joined')
      })
    }

    // A short drop (Wi-Fi blip, network switch) doesn't end the call: the video is peer to peer and
    // keeps flowing, and the server holds our seat for a while. If the server restored our session
    // we simply carry on; otherwise we start over and rejoin.
    socket.on('connect', () => {
      if (socket.recovered && inRoom) {
        socket.emit('media-state', mediaStateRef.current)
        setStatus('joined')
        return
      }
      inRoom = false
      closeAll()
      join()
    })
    socket.on('disconnect', (reason) => {
      // The server only disconnects us on purpose (signed out or replaced), and says why first.
      if (reason === 'io server disconnect') return
      setStatus('reconnecting')
    })
    const fail = (message) => {
      setStatus('error')
      setError(message)
      socket.disconnect()
      closeAll()
    }
    socket.on('replaced', () => fail('You joined this meeting from another tab or device, so it ended here.'))
    socket.on('signed-out', () => {
      clearToken()
      fail('You signed out of Meetly, so you left the meeting.')
    })
    socket.on('game-ended', (info) => setGameEnded({ ...info, at: Date.now() }))
    // The server kept our connection but gave up our seat: start over in the same room.
    socket.on('rejoin', () => {
      inRoom = false
      closeAll()
      join()
    })
    socket.on('connect_error', (err) => {
      if (err.message === 'unauthorized') fail('Your session has expired. Please sign in again.')
      else setStatus('reconnecting')
    })
    socket.on('peer-joined', (peer) => {
      createConnection(peer, true)
      // Newcomers only learn our mute/camera state from the next broadcast, so send one now.
      socket.emit('media-state', mediaStateRef.current)
    })
    socket.on('peer-media', (id, media) => updatePeer(id, { media }))
    socket.on('peer-left', removePeer)
    socket.on('signal', handleSignal)
    socket.on('chat-message', (message) => setMessages((current) => [...current, message]))
    socket.on('game-state', setGame)
    socket.on('scoreboard', setScoreboard)
    socket.on('game-frame', (frame) => frameListenersRef.current.forEach((listener) => listener(frame)))

    // Connect only once the TURN/STUN list is known, so the first peer connections already use it.
    api('ice-servers')
      .then((data) => { if (data.iceServers?.length) iceServers = data.iceServers })
      .catch(() => {})
      .finally(() => { if (!cancelled) socket.connect() })

    return () => {
      cancelled = true
      socket.emit('leave-room')
      socket.disconnect()
      closeAll()
      socketRef.current = null
    }
  }, [enabled, roomCode, removePeer, updatePeer, attachLocalTracks])

  // The camera may only become available after joining; pass it to everyone already connected.
  useEffect(() => {
    connectionsRef.current.forEach(attachLocalTracks)
  }, [localStream, attachLocalTracks])

  const { audio, video, screen } = mediaState || {}
  useEffect(() => {
    if (socketRef.current?.connected) socketRef.current.emit('media-state', { audio, video, screen })
  }, [audio, video, screen])

  const setScreenTrack = useCallback((track) => {
    screenTrackRef.current = track
    connectionsRef.current.forEach(attachLocalTracks)
  }, [attachLocalTracks])

  const sendMessage = useCallback((text) => socketRef.current?.emit('chat-message', text), [])

  // Sends a game action and resolves with the server's reply; the new game state arrives as 'game-state'.
  const gameAction = useCallback((event, ...args) => new Promise((resolve) => {
    const socket = socketRef.current
    if (!socket?.connected) return resolve({ ok: false, error: 'You are offline. Reconnecting…' })
    socket.timeout(8000).emit(event, ...args, (err, reply) => resolve(err ? { ok: false, error: 'The server didn’t answer. Try again.' } : reply))
  }), [])

  // Real-time games get many small updates a second. They skip React state, so the room doesn't
  // re-render for each one, and either side may drop some on a poor connection.
  const liveGame = useMemo(() => ({
    subscribe: (listener) => {
      frameListenersRef.current.add(listener)
      return () => frameListenersRef.current.delete(listener)
    },
    send: (input) => { if (socketRef.current?.connected) socketRef.current.volatile.emit('game-input', input) },
  }), [])

  return { selfId, peers, messages, game, liveGame, scoreboard, gameEnded, status, error, sendMessage, gameAction, setScreenTrack }
}

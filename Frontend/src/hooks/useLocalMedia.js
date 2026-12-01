import { useCallback, useEffect, useRef, useState } from 'react'

const VIDEO = { width: { ideal: 1280 }, height: { ideal: 720 } }
const AUDIO = { echoCancellation: true, noiseSuppression: true }
const SAVED = { video: 'meetly_camera', audio: 'meetly_mic' }

// Virtual cameras (phone-as-webcam apps, streaming software) often register first and win the
// browser's default pick, which shows a blank or test-pattern image instead of the real camera.
const VIRTUAL_CAMERA = /virtual|droidcam|obs|snap camera|manycam|xsplit|epoccam|iriun|camo\b|ndi/i

const readSaved = (kind) => {
  try { return localStorage.getItem(SAVED[kind]) || '' } catch { return '' }
}
const save = (kind, id) => {
  try { localStorage.setItem(SAVED[kind], id) } catch { /* private mode: just don't remember it */ }
}

// `deviceId` without `exact` is a preference: if the saved device was unplugged, the browser
// quietly picks another one instead of failing.
const constraintsFor = (kind, deviceId, exact = false) => {
  const base = kind === 'video' ? VIDEO : AUDIO
  return deviceId ? { ...base, deviceId: exact ? { exact: deviceId } : deviceId } : base
}

const describeFailure = (error) => {
  if (error?.name === 'NotAllowedError' || error?.name === 'SecurityError') return 'blocked'
  if (error?.name === 'NotFoundError' || error?.name === 'OverconstrainedError') return 'missing'
  if (error?.name === 'NotReadableError' || error?.name === 'AbortError') return 'busy'
  return 'blocked'
}

const MESSAGES = {
  video: {
    blocked: 'Camera access is blocked. You can still join with audio, or allow the camera in your browser.',
    missing: 'No camera found. You can still join with audio.',
    busy: 'Your camera is being used by another app. Close it, or join with audio.',
  },
  audio: {
    blocked: 'Microphone access is blocked. You can still join with video, or allow the microphone in your browser.',
    missing: 'No microphone found. You can still join with video; others won’t hear you.',
    busy: 'Your microphone is being used by another app. Close it, or join with video only.',
  },
  both: {
    blocked: 'Camera and microphone are blocked. Allow access in your browser to be seen and heard.',
    missing: 'No camera or microphone found. You can still join to watch, listen and chat.',
    busy: 'Your camera and microphone are being used by another app.',
  },
}

// Owns the camera and microphone for the whole meeting, from the lobby preview through the call.
export default function useLocalMedia() {
  const streamRef = useRef(null)
  const [stream, setStream] = useState(null)
  const [cameraOn, setCameraOn] = useState(true)
  const [micOn, setMicOn] = useState(true)
  const [error, setError] = useState('')
  const [devices, setDevices] = useState({ video: [], audio: [] })
  const enabledRef = useRef({ video: true, audio: true })

  const adopt = useCallback((media) => {
    streamRef.current = media
    setStream(media)
  }, [])

  const refreshDevices = useCallback(async () => {
    const list = await navigator.mediaDevices?.enumerateDevices?.().catch(() => []) || []
    const pick = (kind) => list.filter((device) => device.kind === kind && device.deviceId)
      .map((device, i) => ({ id: device.deviceId, label: device.label || `${kind === 'videoinput' ? 'Camera' : 'Microphone'} ${i + 1}` }))
    setDevices({ video: pick('videoinput'), audio: pick('audioinput') })
    return list
  }, [])

  // Swaps one kind of track for the chosen device, keeping the other track as it is.
  const switchDevice = useCallback(async (kind, deviceId) => {
    save(kind, deviceId)
    let fresh
    try {
      fresh = await navigator.mediaDevices.getUserMedia({ [kind]: constraintsFor(kind, deviceId, true) })
    } catch (err) {
      setError(MESSAGES[kind][describeFailure(err)])
      return false
    }
    const track = fresh.getTracks()[0]
    track.enabled = enabledRef.current[kind]
    const current = streamRef.current
    current?.getTracks().filter((old) => old.kind === kind).forEach((old) => old.stop())
    // A new MediaStream object lets React, the preview and every peer connection pick up the change.
    adopt(new MediaStream([...(current?.getTracks().filter((old) => old.kind !== kind) || []), track]))
    if (kind === 'video') setCameraOn(enabledRef.current.video)
    else setMicOn(enabledRef.current.audio)
    setError('')
    return true
  }, [adopt])

  useEffect(() => {
    let active = true
    const keep = (media) => {
      if (!active) {
        media.getTracks().forEach((track) => track.stop())
        return false
      }
      return true
    }

    const acquire = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('This browser can’t use a camera or microphone. Try a recent Chrome, Edge or Firefox over HTTPS.')
        return
      }
      const wanted = { video: constraintsFor('video', readSaved('video')), audio: constraintsFor('audio', readSaved('audio')) }
      try {
        const media = await navigator.mediaDevices.getUserMedia(wanted)
        if (!keep(media)) return
        adopt(media)
      } catch {
        // Ask for each separately, so a missing or blocked microphone doesn't also cost us the camera.
        const [video, audio] = await Promise.allSettled([
          navigator.mediaDevices.getUserMedia({ video: wanted.video }),
          navigator.mediaDevices.getUserMedia({ audio: wanted.audio }),
        ])
        const tracks = [video, audio].filter((result) => result.status === 'fulfilled').flatMap((result) => result.value.getTracks())
        const media = new MediaStream(tracks)
        if (!keep(media)) return
        if (tracks.length) adopt(media)
        if (video.status === 'rejected') setCameraOn(false)
        if (audio.status === 'rejected') setMicOn(false)
        if (video.status === 'rejected' && audio.status === 'rejected') setError(MESSAGES.both[describeFailure(video.reason)])
        else if (video.status === 'rejected') setError(MESSAGES.video[describeFailure(video.reason)])
        else if (audio.status === 'rejected') setError(MESSAGES.audio[describeFailure(audio.reason)])
      }

      // Device names are only readable once permission is granted, so list them now.
      const list = await refreshDevices()
      if (!active) return
      // First visit: if the browser chose a virtual camera but a real one is plugged in, use the real one.
      const track = streamRef.current?.getVideoTracks()[0]
      if (!readSaved('video') && track && VIRTUAL_CAMERA.test(track.label)) {
        const real = list.find((device) => device.kind === 'videoinput' && device.deviceId && !VIRTUAL_CAMERA.test(device.label))
        if (real) await switchDevice('video', real.deviceId)
      }
    }
    acquire()

    const onChange = () => { refreshDevices() }
    navigator.mediaDevices?.addEventListener?.('devicechange', onChange)
    return () => {
      active = false
      navigator.mediaDevices?.removeEventListener?.('devicechange', onChange)
      streamRef.current?.getTracks().forEach((track) => track.stop())
    }
  }, [refreshDevices, switchDevice, adopt])

  const setTrackEnabled = (kind, enabled) => {
    enabledRef.current[kind] = enabled
    streamRef.current?.getTracks().filter((track) => track.kind === kind).forEach((track) => { track.enabled = enabled })
  }

  const toggleCamera = useCallback(() => {
    setCameraOn((on) => {
      setTrackEnabled('video', !on)
      return !on
    })
  }, [])

  const toggleMic = useCallback(() => {
    setMicOn((on) => {
      setTrackEnabled('audio', !on)
      return !on
    })
  }, [])

  const hasVideo = Boolean(stream?.getVideoTracks().length)
  const hasAudio = Boolean(stream?.getAudioTracks().length)
  const selected = {
    video: stream?.getVideoTracks()[0]?.getSettings().deviceId || '',
    audio: stream?.getAudioTracks()[0]?.getSettings().deviceId || '',
  }

  return {
    stream, cameraOn: cameraOn && hasVideo, micOn: micOn && hasAudio, hasVideo, hasAudio, toggleCamera, toggleMic, error,
    devices, selected, switchDevice,
  }
}

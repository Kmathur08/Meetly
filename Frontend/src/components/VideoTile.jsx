import { useEffect, useRef } from 'react'

const initials = (name) => (name || '?').trim().split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase()

export default function VideoTile({ stream, name, muted = false, mirrored = false, showVideo = true, micOn = true, label }) {
  const videoRef = useRef(null)

  useEffect(() => {
    if (videoRef.current && videoRef.current.srcObject !== stream) videoRef.current.srcObject = stream || null
  }, [stream, showVideo])

  return <figure className={`video-tile${showVideo ? '' : ' no-video'}`}>
    {showVideo
      ? <video ref={videoRef} autoPlay playsInline muted={muted} className={mirrored ? 'mirrored' : ''} />
      // Keep audio playing for remote people who turned their camera off.
      : <>{!muted && <audio ref={videoRef} autoPlay />}<span className="tile-avatar">{initials(name)}</span></>}
    <figcaption>
      {!micOn && <span className="tile-muted" role="img" aria-label="Microphone off"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3l18 18M9 9v2a3 3 0 0 0 5.1 2.1M15 9.3V6a3 3 0 0 0-5.7-1.3" /><path d="M5 11a7 7 0 0 0 11.5 5.4M19 11a7 7 0 0 1-.6 2.8M12 18v3" /></svg></span>}
      <span>{name}{label ? ` · ${label}` : ''}</span>
    </figcaption>
  </figure>
}

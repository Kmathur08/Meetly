import { useEffect, useState } from 'react'
import { withAuthGuard } from '../utils/authGuard'
import './home.css'
import Brand from '../components/Brand'
import { api, clearToken } from '../lib/api'
import { createRoomCode, parseRoomCode } from '../lib/roomCode'
import useHashRoute from '../hooks/useHashRoute'

// How many recent rooms the workspace shows; #history shows everything the server keeps.
const RECENT = 5

function Home({ user }) {
  const route = useHashRoute()
  const onHistory = route === 'history'

  // Switching between the workspace and the history page starts at the top, like a new page.
  useEffect(() => { window.scrollTo(0, 0) }, [onHistory])
  // null while loading, so an empty history isn't shown before the real one arrives.
  const [meetings, setMeetings] = useState(null)
  const [meetingCode, setMeetingCode] = useState('')
  const [error, setError] = useState('')
  // Accounts made before emails were collected can't reset their password until they add one.
  const [email, setEmail] = useState(user.email || '')
  const [emailDraft, setEmailDraft] = useState('')
  const [emailStatus, setEmailStatus] = useState({ type: '', message: '' })
  const [savingEmail, setSavingEmail] = useState(false)

  useEffect(() => {
    api('get_all_activity')
      .then((data) => setMeetings(data.meetings || []))
      .catch(() => setMeetings([]))
  }, [])

  // The meeting page records the visit itself, so this only navigates.
  const startMeeting = (event) => {
    event.preventDefault()
    if (meetingCode.trim() && !parseRoomCode(meetingCode)) return setError('That meeting code or link doesn\'t look right.')
    window.location.hash = `meet/${parseRoomCode(meetingCode) || createRoomCode()}`
  }

  const saveEmail = async (event) => {
    event.preventDefault()
    setSavingEmail(true)
    try {
      const data = await api('email', { method: 'POST', body: { email: emailDraft } })
      setEmail(data.email)
      setEmailStatus({ type: 'success', message: data.message })
    } catch (err) {
      setEmailStatus({ type: 'error', message: err.message })
    } finally {
      setSavingEmail(false)
    }
  }

  const signOut = async () => {
    await api('logout', { method: 'POST' }).catch(() => {})
    clearToken()
    window.location.hash = 'top'
  }

  return <main className="home-page">
    <header className="home-header"><a className="brand" href="#home"><Brand /><span>Meetly</span></a><nav><a className={onHistory ? '' : 'home-active'} href="#home" aria-current={onHistory ? undefined : 'page'}>Workspace</a><a className={onHistory ? 'home-active' : ''} href="#history" aria-current={onHistory ? 'page' : undefined}>History</a></nav><div className="home-user"><span>{user.name}</span><button onClick={signOut}>Sign out</button></div></header>
    <section className="home-content">
      {onHistory ? <History meetings={meetings} /> : <>
        <div className="home-welcome"><span className="eyebrow">YOUR WORKSPACE</span><h1>Good to see you,<br /><em>{user.name.split(' ')[0]}.</em></h1><p>Start a focused room or return to a conversation from your recent history.</p></div>
        <form className="home-actions" onSubmit={startMeeting} noValidate>
          <label>Start or join a room<input value={meetingCode} onChange={(event) => { setMeetingCode(event.target.value); setError('') }} placeholder="Enter a code or paste a link, or leave empty for a new room" aria-invalid={Boolean(error)} aria-describedby={error ? 'home-error' : undefined} /></label>
          <button className="button button-primary" type="submit">Enter meeting <span>→</span></button>
          {error && <p className="home-error" id="home-error" role="alert">{error}</p>}
        </form>
        {!email && <form className="email-card" onSubmit={saveEmail}>
          <div><strong>Add an email to your account</strong><p>Without one, you can’t reset your password if you forget it.</p></div>
          <input type="email" value={emailDraft} onChange={(event) => { setEmailDraft(event.target.value); setEmailStatus({ type: '', message: '' }) }} placeholder="you@example.com" aria-label="Email" autoComplete="email" required />
          <button className="button button-primary button-small" disabled={savingEmail}>{savingEmail ? 'Saving…' : 'Save email'}</button>
          {emailStatus.message && <p className={`email-status ${emailStatus.type}`} role="status">{emailStatus.message}</p>}
        </form>}
        {email && emailStatus.type === 'success' && <p className="email-saved" role="status">✓ {emailStatus.message}</p>}
        <section className="history-section"><div className="section-heading compact"><div><span className="eyebrow">RECENT ROOMS</span><h2>Meeting history</h2></div>{meetings?.length > 0 && <a href="#history">View all →</a>}</div><MeetingList meetings={meetings && meetings.slice(0, RECENT)} /></section>
      </>}
    </section>
  </main>
}

function MeetingList({ meetings }) {
  if (meetings === null) return <div className="history-empty">Loading your meetings…</div>
  if (meetings.length === 0) return <div className="history-empty">Your recent rooms will appear here.</div>
  return <div className="history-list">{meetings.map((meeting) => <a className="history-row" href={`#meet/${meeting.meetingcode}`} key={meeting._id}><span className="history-icon">↗</span><span><strong>{meeting.meetingcode}</strong><small>{new Date(meeting.date).toLocaleString()}</small></span><b>Join room →</b></a>)}</div>
}

function History({ meetings }) {
  return <section className="history-section history-page">
    <a className="history-back" href="#home">← Back to workspace</a>
    <div className="section-heading compact"><div><span className="eyebrow">HISTORY</span><h2>All your meetings</h2></div>{meetings?.length > 0 && <span className="history-count">{meetings.length} {meetings.length === 1 ? 'room' : 'rooms'}</span>}</div>
    <p className="history-note">Your 50 most recent rooms. Open one to join it again.</p>
    <MeetingList meetings={meetings} />
  </section>
}

const GuardedHome = withAuthGuard(Home)
export default GuardedHome
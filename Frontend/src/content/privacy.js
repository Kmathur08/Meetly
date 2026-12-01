// The privacy page (/privacy). Keep it in step with what the backend actually stores
// (Backend/src/models) and the services it uses; update PRIVACY_UPDATED when it changes.
export const PRIVACY_UPDATED = '2026-11-30'

export const PRIVACY_INTRO = 'Meetly is built to collect as little as possible. This page explains, in plain language, what we store, what we never store and who helps us run the service.'

export const PRIVACY = [
  ['What we store', [
    'Your account: your name, username and email address, and your password, which is stored only as a bcrypt hash.',
    'Your meeting history: the code of each meeting you join and when you joined, so your home page can show recent meetings.',
    'Sign-in sessions: a hash of your sign-in token and when it expires. Expired sessions are deleted automatically.',
    'Password resets: a hash of the reset link we email you, plus when it was sent and when it expires.',
  ]],
  ['What we never store', [
    'Your video and audio. Calls are peer to peer: media goes directly between participants’ browsers and is encrypted in transit with DTLS-SRTP. When a direct connection is not possible, the encrypted media may pass through a relay (TURN) server, which cannot read it.',
    'Chat messages. They are kept in server memory only while the room is in use, so people who join late can read recent messages, and are never written to our database.',
    'Game moves and scores. They are held in memory for the room only.',
    'Advertising or analytics data. Meetly has no ad or analytics trackers, and we do not sell your data.',
  ]],
  ['How we use your data', [
    'To create your account, sign you in, show your meeting history and let you reset your password.',
    'To show your name to the other people in a meeting you join.',
  ]],
  ['Services that help run Meetly', [
    'Vercel serves the website and Render runs the server.',
    'MongoDB stores account data.',
    'Brevo sends password reset emails.',
    'Your browser may contact a public STUN server, such as Google’s, to find a network route for the call.',
  ]],
  ['Data kept in your browser', [
    'Your sign-in token is kept in your browser’s local storage so you stay signed in. Signing out removes it. Meetly does not use tracking cookies.',
  ]],
  ['Your choices', [
    'You can sign out at any time. To have your account and meeting history deleted, open an issue on our GitHub page and we will remove them.',
  ]],
]

import { useEffect, useState } from 'react'
import { api, clearToken, getToken, onSignedOutElsewhere, SLOW_REQUEST_MS } from '../lib/api'

const redirectToSignIn = () => {
  sessionStorage.setItem('meetly_next', window.location.hash.slice(1))
  window.location.hash = 'signin'
}

export function withAuthGuard(Component) {
  return function AuthGuard(props) {
    const [user, setUser] = useState(null)
    const [slow, setSlow] = useState(false)

    useEffect(() => {
      const timer = window.setTimeout(() => setSlow(true), SLOW_REQUEST_MS)
      return () => window.clearTimeout(timer)
    }, [])

    useEffect(() => {
      if (!getToken()) return redirectToSignIn()

      let active = true
      api('me')
        .then((data) => active && setUser(data.user))
        .catch((error) => {
          if (!active) return
          // Keep the token on network errors; only a rejected session should sign the user out.
          if (error.status === 401) {
            clearToken()
            redirectToSignIn()
          } else {
            setUser(false)
          }
        })
      return () => { active = false }
    }, [])

    // Signing out in another tab signs this one out too (and leaves any meeting it is in).
    useEffect(() => onSignedOutElsewhere(redirectToSignIn), [])

    if (user === false) return <main className="guard-loading">Can't reach Meetly right now. <button onClick={() => window.location.reload()}>Try again</button></main>
    if (!user) {
      return <main className="guard-loading" role="status">
        {slow ? 'Waking up the Meetly server. After a quiet spell this can take up to a minute…' : 'Checking your Meetly session…'}
      </main>
    }
    return <Component {...props} user={user} />
  }
}

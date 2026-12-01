const API_URL = import.meta.env.VITE_API_URL
const TOKEN_KEY = 'meetly_token'
const REQUEST_TIMEOUT_MS = 75000
// After this long without an answer the server is probably waking up from sleep (Render's free plan).
export const SLOW_REQUEST_MS = 4000

export const getToken = () => localStorage.getItem(TOKEN_KEY)
export const setToken = (token) => localStorage.setItem(TOKEN_KEY, token)
export const clearToken = () => localStorage.removeItem(TOKEN_KEY)

// Calls back when another tab signs out (or clears site data), so this tab can follow.
// The storage event only fires in the other tabs, never in the one that made the change.
export function onSignedOutElsewhere(callback) {
  const handle = (event) => {
    if ((event.key === TOKEN_KEY || event.key === null) && !getToken()) callback()
  }
  window.addEventListener('storage', handle)
  return () => window.removeEventListener('storage', handle)
}

export class ApiError extends Error {
  constructor(message, status) {
    super(message)
    this.status = status
  }
}

export async function api(path, { method = 'GET', body, auth = true } = {}) {
  const headers = {}
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  const token = getToken()
  if (auth && token) headers.Authorization = `Bearer ${token}`

  let response
  try {
    response = await fetch(`${API_URL}/${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      // A sleeping free-tier server can take up to a minute to wake; don't wait forever beyond that.
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
  } catch (err) {
    if (err?.name === 'TimeoutError') throw new ApiError('Meetly’s server is taking too long to answer. Please try again in a moment.', 0)
    throw new ApiError('Unable to reach Meetly. Check your connection and try again.', 0)
  }

  const data = await response.json().catch(() => ({}))
  if (response.status === 401 && auth) clearToken()
  if (!response.ok) throw new ApiError(data.message || 'Something went wrong. Please try again.', response.status)
  return data
}

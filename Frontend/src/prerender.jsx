// Built by scripts/prerender.mjs with Vite's SSR mode; never shipped to the browser.
import { StrictMode } from 'react'
import { renderToString } from 'react-dom/server'
import LandingPage from './pages/landing'
import { GamePage, GamesHubPage, PrivacyPage } from './pages/static/StaticPages'
import { crumbsFor } from './content/navigation'
import { APP_ROUTES } from './hooks/useHashRoute'
import { DEFINITION, FACTS, FAQ, HOW_IT_WORKS, SITE, USE_CASES } from './content/site'
import { GAME_GUIDES, GAMES_HUB } from './content/games'
import { PRIVACY, PRIVACY_INTRO, PRIVACY_UPDATED } from './content/privacy'

export { APP_ROUTES, crumbsFor, DEFINITION, FACTS, FAQ, GAME_GUIDES, GAMES_HUB, HOW_IT_WORKS, PRIVACY, PRIVACY_INTRO, PRIVACY_UPDATED, SITE, USE_CASES }

const render = (element) => renderToString(<StrictMode>{element}</StrictMode>)

export const renderLanding = () => render(<LandingPage />)
export const renderGamesHub = () => render(<GamesHubPage />)
export const renderGame = (guide) => render(<GamePage guide={guide} />)
export const renderPrivacy = () => render(<PrivacyPage />)

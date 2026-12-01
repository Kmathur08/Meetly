// Content pages that live at real URLs (/games, /games/<slug>, /privacy) so search engines and AI
// assistants can index them. scripts/prerender.mjs renders them to plain HTML at build time; they
// ship without the app's JavaScript, so every link here is an ordinary link back into the site.
import Brand from '../../components/Brand'
import GameIcon from '../../games/GameIcon'
import { GAME_GUIDES, GAMES_HUB } from '../../content/games'
import { PRIVACY, PRIVACY_INTRO, PRIVACY_UPDATED } from '../../content/privacy'
import { SITE } from '../../content/site'
import { crumbsFor, FOOTER_LINKS, NAV_LINKS } from '../../content/navigation'

export function SiteFooter() {
  return <footer>
    <div className="footer-inner">
      <a className="brand" href="/"><Brand /><span>Meetly</span></a>
      <nav aria-label="Footer">{FOOTER_LINKS.map(([href, label]) => <a key={label} href={href}>{label}</a>)}</nav>
    </div>
    <p>© 2026 Meetly. Free video meetings for small teams, with games built in.</p>
  </footer>
}

function Layout({ crumbs, children }) {
  return <>
    <header className="site-header">
      <div className="nav-shell">
        <a className="brand" href="/" aria-label="Meetly home"><Brand /><span>Meetly</span></a>
        <nav className="desktop-nav" aria-label="Primary navigation">{NAV_LINKS.map(([href, label]) => <a key={label} href={href}>{label}</a>)}</nav>
        <div className="nav-actions"><a className="sign-in" href="/#signin">Sign in</a><a className="button button-primary button-small" href="/#signup">Get started free</a></div>
      </div>
    </header>
    <main className="content-page section-shell">
      <nav className="breadcrumbs" aria-label="Breadcrumb">
        <ol>{crumbs.map(([href, label], i) => <li key={label}>{i === crumbs.length - 1 ? <span aria-current="page">{label}</span> : <a href={href}>{label}</a>}</li>)}</ol>
      </nav>
      {children}
    </main>
    <SiteFooter />
  </>
}

function StartCta({ text }) {
  return <section className="content-cta">
    <h2>{text}</h2>
    <p>Free for up to 6 people. Nothing to install: it runs in Chrome, Edge or Firefox on a laptop or phone.</p>
    <a className="button button-primary" href="/#meet">Start a free meeting <span>→</span></a>
  </section>
}

export function GamesHubPage() {
  return <Layout crumbs={crumbsFor.hub()}>
    <header className="content-head">
      <span className="eyebrow">GAMES ON MEETLY</span>
      <h1>{GAMES_HUB.heading}</h1>
      <p className="content-lead">{GAMES_HUB.intro}</p>
    </header>
    <ul className="game-cards">
      {GAME_GUIDES.map((guide) => <li key={guide.id}>
        <a href={`/games/${guide.slug}`}>
          <GameIcon id={guide.id} size={48} />
          <h2>{guide.name}</h2>
          <p className="game-players">{guide.players}</p>
          <p>{guide.description}</p>
          <span className="game-more">How to play →</span>
        </a>
      </li>)}
    </ul>
    <section className="content-section">
      <h2>How to play games on a Meetly call</h2>
      <ol className="content-steps">
        <li>Start a free meeting and share the link with up to five people.</li>
        <li>Press <b>Games</b> in the meeting toolbar and pick a game.</li>
        <li>Players take a seat; everyone else in the room can watch the board live.</li>
        <li>Wins are added to the room scoreboard, so you can keep score across games.</li>
      </ol>
    </section>
    <StartCta text="Start a call and play together" />
  </Layout>
}

export function GamePage({ guide }) {
  const others = GAME_GUIDES.filter((other) => other.id !== guide.id)
  return <Layout crumbs={crumbsFor.game(guide)}>
    <header className="content-head content-head-game">
      <GameIcon id={guide.id} size={64} />
      <div>
        <span className="eyebrow">{guide.players.toUpperCase()} · FREE</span>
        <h1>{guide.heading}</h1>
      </div>
    </header>
    <p className="content-lead">{guide.intro}</p>
    <section className="content-section">
      <h2>How to play {guide.name}</h2>
      <ol className="steps-list content-howto">{guide.steps.map(([title, text]) => <li key={title}><h3>{title}</h3><p>{text}</p></li>)}</ol>
    </section>
    <section className="content-section faq">
      <h2>{guide.name} questions</h2>
      <div className="faq-list">{guide.faq.map(([q, a]) => <details key={q} open><summary><h3>{q}</h3></summary><p>{a}</p></details>)}</div>
    </section>
    <StartCta text={`Play ${guide.name} with friends now`} />
    <section className="content-section">
      <h2>More games to play on a video call</h2>
      <ul className="game-links">{others.map((other) => <li key={other.id}><a href={`/games/${other.slug}`}><GameIcon id={other.id} size={32} /><span>{other.name}</span></a></li>)}</ul>
    </section>
  </Layout>
}

export function PrivacyPage() {
  return <Layout crumbs={crumbsFor.privacy()}>
    <header className="content-head">
      <span className="eyebrow">PRIVACY</span>
      <h1>Meetly privacy policy</h1>
      <p className="content-lead">{PRIVACY_INTRO}</p>
      <p className="content-meta">Last updated <time dateTime={PRIVACY_UPDATED}>{new Date(`${PRIVACY_UPDATED}T00:00:00Z`).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' })}</time></p>
    </header>
    {PRIVACY.map(([heading, items]) => <section className="content-section prose" key={heading}>
      <h2>{heading}</h2>
      <ul>{items.map((item) => <li key={item}>{item}</li>)}</ul>
    </section>)}
    <section className="content-section prose">
      <h2>Contact</h2>
      <p>Questions about privacy? Open an issue on <a href={SITE.github}>Meetly’s GitHub page</a>.</p>
    </section>
  </Layout>
}

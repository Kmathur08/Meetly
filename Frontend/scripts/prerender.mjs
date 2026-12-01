// Runs after `vite build`. Writes every public page as real HTML so search engines and AI
// assistants can read it without running JavaScript:
//   /                 the landing page (the app hydrates it)
//   /games            the games hub          } plain HTML, no app JavaScript
//   /games/<slug>     one page per game      }
//   /privacy          the privacy policy     }
// Each page gets its own title, description, canonical URL, social tags and structured data.
// Also generates robots.txt, sitemap.xml, llms.txt and llms-full.txt from src/content.
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'vite'

const root = fileURLToPath(new URL('..', import.meta.url))
const dist = `${root}dist`
const ssrOut = `${root}dist-prerender`

await build({ root, logLevel: 'warn', build: { ssr: 'src/prerender.jsx', outDir: ssrOut, emptyOutDir: true } })
const content = await import(pathToFileURL(`${ssrOut}/prerender.js`).href)
await rm(ssrOut, { recursive: true, force: true })
const {
  SITE, FAQ, APP_ROUTES, DEFINITION, FACTS, USE_CASES, HOW_IT_WORKS,
  GAME_GUIDES, GAMES_HUB, PRIVACY, PRIVACY_INTRO, PRIVACY_UPDATED, crumbsFor,
} = content

const escape = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const absolute = (path) => new URL(path, SITE.url).href
const jsonLd = (data) => `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`
const today = new Date().toISOString().slice(0, 10)

// "2 to 6 players" → { minValue: 2, maxValue: 6 }; "2 players" → { minValue: 2, maxValue: 2 }
const playerRange = (players) => {
  const [min, max = min] = players.match(/\d+/g).map(Number)
  return { '@type': 'QuantitativeValue', minValue: min, maxValue: max }
}

// ---------- Structured data ----------

const organization = {
  '@type': 'Organization',
  '@id': `${SITE.url}/#organization`,
  name: SITE.name,
  url: `${SITE.url}/`,
  logo: absolute('/icon-512.png'),
  sameAs: [SITE.github],
}

const website = {
  '@type': 'WebSite',
  '@id': `${SITE.url}/#website`,
  url: `${SITE.url}/`,
  name: SITE.name,
  description: SITE.description,
  inLanguage: 'en',
  publisher: { '@id': `${SITE.url}/#organization` },
}

const breadcrumbs = (crumbs) => ({
  '@type': 'BreadcrumbList',
  itemListElement: crumbs.map(([path, name], i) => ({ '@type': 'ListItem', position: i + 1, name, item: absolute(path) })),
})

const webPage = (path, type, name, description, extra = {}) => ({
  '@type': type,
  '@id': `${absolute(path)}#webpage`,
  url: absolute(path),
  name,
  description,
  inLanguage: 'en',
  isPartOf: { '@id': `${SITE.url}/#website` },
  primaryImageOfPage: absolute(SITE.image),
  dateModified: today,
  ...extra,
})

const faqPage = (path, pairs) => ({
  '@type': 'FAQPage',
  '@id': `${absolute(path)}#faq`,
  mainEntity: pairs.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
})

const graph = (...nodes) => ({ '@context': 'https://schema.org', '@graph': [website, organization, ...nodes] })

const landingData = graph(
  webPage('/', 'WebPage', SITE.title, DEFINITION, {
    '@id': `${SITE.url}/#webpage`,
    about: { '@id': `${SITE.url}/#app` },
    mainEntity: { '@id': `${SITE.url}/#app` },
    // Tells voice assistants which parts read well aloud.
    speakable: { '@type': 'SpeakableSpecification', cssSelector: ['.glance-definition', '.faq-list p'] },
  }),
  {
    '@type': 'WebApplication',
    '@id': `${SITE.url}/#app`,
    name: SITE.name,
    url: `${SITE.url}/`,
    description: SITE.description,
    applicationCategory: 'CommunicationApplication',
    operatingSystem: 'Any (runs in Chrome, Edge or Firefox)',
    browserRequirements: 'Requires a browser with WebRTC, camera and microphone access.',
    isAccessibleForFree: true,
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
    featureList: SITE.features,
    additionalProperty: FACTS.map(([name, value]) => ({ '@type': 'PropertyValue', name, value })),
    image: absolute(SITE.image),
    publisher: { '@id': `${SITE.url}/#organization` },
  },
  {
    '@type': 'HowTo',
    '@id': `${SITE.url}/#how-it-works`,
    name: 'How to start a free video meeting on Meetly',
    totalTime: 'PT1M',
    estimatedCost: { '@type': 'MonetaryAmount', currency: 'USD', value: '0' },
    tool: [{ '@type': 'HowToTool', name: 'A web browser with a camera and microphone' }],
    step: HOW_IT_WORKS.map(([name, text], i) => ({ '@type': 'HowToStep', position: i + 1, name, text, url: `${SITE.url}/#how-it-works` })),
  },
  faqPage('/', FAQ.map(({ q, a }) => [q, a])),
)

const hubData = graph(
  webPage('/games', 'CollectionPage', GAMES_HUB.title, GAMES_HUB.description, { mainEntity: { '@id': `${absolute('/games')}#list` } }),
  {
    '@type': 'ItemList',
    '@id': `${absolute('/games')}#list`,
    name: 'Games you can play on a Meetly video call',
    numberOfItems: GAME_GUIDES.length,
    itemListElement: GAME_GUIDES.map((guide, i) => ({ '@type': 'ListItem', position: i + 1, name: guide.name, url: absolute(`/games/${guide.slug}`) })),
  },
  breadcrumbs(crumbsFor.hub()),
)

const gameData = (guide) => {
  const path = `/games/${guide.slug}`
  return graph(
    webPage(path, 'WebPage', guide.title, guide.description, { about: { '@id': `${absolute(path)}#game` } }),
    {
      '@type': 'Game',
      '@id': `${absolute(path)}#game`,
      name: guide.name,
      description: guide.description,
      url: absolute(path),
      numberOfPlayers: playerRange(guide.players),
      isPartOf: { '@id': `${SITE.url}/#app` },
    },
    {
      '@type': 'HowTo',
      '@id': `${absolute(path)}#how-to-play`,
      name: `How to play ${guide.name} on a video call`,
      estimatedCost: { '@type': 'MonetaryAmount', currency: 'USD', value: '0' },
      step: guide.steps.map(([name, text], i) => ({ '@type': 'HowToStep', position: i + 1, name, text })),
    },
    faqPage(path, guide.faq),
    breadcrumbs(crumbsFor.game(guide)),
  )
}

const privacyData = graph(
  webPage('/privacy', 'WebPage', 'Privacy policy | Meetly', PRIVACY_INTRO, { dateModified: PRIVACY_UPDATED }),
  breadcrumbs(crumbsFor.privacy()),
)

// ---------- Pages ----------

// The built index.html is the template: it carries the hashed CSS and JS file names.
const template = await readFile(`${dist}/index.html`, 'utf8')

// Someone opening an invite link (#meet/…) must not see the landing page flash first.
const clearForAppRoutes = `<script>(function(){var r=location.hash.slice(1);if(${JSON.stringify(APP_ROUTES)}.some(function(n){return r===n||r.indexOf(n+'/')===0}))document.getElementById('root').textContent=''})()</script>`

const renderPage = ({ path, title, description, body, data, app = false, ogType = 'website' }) => {
  let html = template
  const replaceOnce = (pattern, replacement) => {
    if (!pattern.test(html)) throw new Error(`prerender: ${pattern} not found in dist/index.html`)
    html = html.replace(pattern, () => replacement)
  }
  const url = absolute(path)
  const headTags = [
    `<link rel="canonical" href="${url}" />`,
    '<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1" />',
    `<meta name="application-name" content="${SITE.name}" />`,
    '<link rel="apple-touch-icon" href="/apple-touch-icon.png" />',
    '<link rel="manifest" href="/site.webmanifest" />',
    `<link rel="alternate" type="text/plain" title="${SITE.name} summary for AI assistants" href="/llms.txt" />`,
    `<meta property="og:type" content="${ogType}" />`,
    `<meta property="og:site_name" content="${SITE.name}" />`,
    `<meta property="og:url" content="${url}" />`,
    `<meta property="og:title" content="${escape(title)}" />`,
    `<meta property="og:description" content="${escape(description)}" />`,
    `<meta property="og:image" content="${absolute(SITE.image)}" />`,
    '<meta property="og:image:width" content="1200" />',
    '<meta property="og:image:height" content="630" />',
    `<meta property="og:image:alt" content="${escape(SITE.imageAlt)}" />`,
    '<meta property="og:locale" content="en_US" />',
    '<meta name="twitter:card" content="summary_large_image" />',
    `<meta name="twitter:title" content="${escape(title)}" />`,
    `<meta name="twitter:description" content="${escape(description)}" />`,
    `<meta name="twitter:image" content="${absolute(SITE.image)}" />`,
    jsonLd(data),
  ].join('\n    ')

  replaceOnce(/<title>[^<]*<\/title>/, `<title>${escape(title)}</title>`)
  replaceOnce(/<meta name="description"[^>]*>/, `<meta name="description" content="${escape(description)}" />`)
  replaceOnce(/<\/head>/, `    ${headTags}\n  </head>`)
  replaceOnce(/<div id="root"><\/div>/, `<div id="root">${body}</div>${app ? `\n    ${clearForAppRoutes}` : ''}`)
  if (!app) {
    // Content pages are finished HTML: drop the app bundle so it doesn't replace them.
    replaceOnce(/\s*<script type="module"[^>]*><\/script>/, '')
    html = html.replace(/\s*<link rel="modulepreload"[^>]*>/g, '')
  }
  return html
}

const pages = [
  { path: '/', file: 'index.html', title: SITE.title, description: SITE.description, body: content.renderLanding(), data: landingData, app: true, lastmod: today, priority: '1.0' },
  { path: '/games', file: 'games/index.html', title: GAMES_HUB.title, description: GAMES_HUB.description, body: content.renderGamesHub(), data: hubData, lastmod: today, priority: '0.8' },
  ...GAME_GUIDES.map((guide) => ({
    path: `/games/${guide.slug}`, file: `games/${guide.slug}/index.html`, title: guide.title, description: guide.description,
    body: content.renderGame(guide), data: gameData(guide), ogType: 'article', lastmod: today, priority: '0.7',
  })),
  { path: '/privacy', file: 'privacy/index.html', title: 'Privacy policy | Meetly', description: PRIVACY_INTRO, body: content.renderPrivacy(), data: privacyData, lastmod: PRIVACY_UPDATED, priority: '0.3' },
]

for (const page of pages) {
  const target = `${dist}/${page.file}`
  await mkdir(dirname(target), { recursive: true })
  await writeFile(target, renderPage(page))
}

// ---------- Crawler files ----------

await writeFile(`${dist}/sitemap.xml`, `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${pages.map((page) => `  <url>
    <loc>${absolute(page.path)}</loc>
    <lastmod>${page.lastmod}</lastmod>
    <priority>${page.priority}</priority>
  </url>`).join('\n')}
</urlset>
`)

// Search and AI crawlers are all welcome; naming the AI ones makes that explicit.
const crawlers = ['Googlebot', 'Bingbot', 'GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'Claude-SearchBot', 'Claude-User', 'PerplexityBot', 'Perplexity-User', 'Google-Extended', 'Applebot', 'Applebot-Extended', 'DuckDuckBot', 'meta-externalagent', 'CCBot']
await writeFile(`${dist}/robots.txt`, `User-agent: *
Allow: /

${crawlers.map((bot) => `User-agent: ${bot}\nAllow: /`).join('\n\n')}

Sitemap: ${SITE.url}/sitemap.xml
`)

// llms.txt: the short summary AI assistants read first (https://llmstxt.org).
// llms-full.txt: everything on the site as plain text, so a model can answer from one request.
const factsList = FACTS.map(([label, value]) => `- ${label}: ${value}`).join('\n')
const faqText = FAQ.map(({ q, a }) => `### ${q}\n\n${a}`).join('\n\n')
const gameLinks = GAME_GUIDES.map((guide) => `- [${guide.name}](${absolute(`/games/${guide.slug}`)}): ${guide.description}`).join('\n')
const links = `- [Start a free meeting](${SITE.url}/#meet)
- [Create an account](${SITE.url}/#signup)
- [All games](${absolute('/games')})
- [Privacy policy](${absolute('/privacy')})
- [Full details for AI assistants](${SITE.url}/llms-full.txt)
- [Source code](${SITE.github})`

await writeFile(`${dist}/llms.txt`, `# ${SITE.name}

> ${DEFINITION}

${SITE.tagline}

Website: ${SITE.url}/
Last updated: ${today}

## Key facts

${factsList}

## Games

${gameLinks}

## FAQ

${faqText}

## Links

${links}
`)

const gameRules = GAME_GUIDES.map((guide) => `### ${guide.name} (${guide.players})

${guide.intro}

${guide.steps.map(([title, text], i) => `${i + 1}. ${title}. ${text}`).join('\n')}

${guide.faq.map(([q, a]) => `- ${q} ${a}`).join('\n')}

Page: ${absolute(`/games/${guide.slug}`)}`).join('\n\n')

await writeFile(`${dist}/llms-full.txt`, `# ${SITE.name}: full description

> ${DEFINITION}

Website: ${SITE.url}/
Last updated: ${today}

## What Meetly is

${SITE.description} ${SITE.tagline}

## Features

${SITE.features.map((feature) => `- ${feature}`).join('\n')}

## Key facts

${factsList}

## How to start a free video meeting on Meetly

${HOW_IT_WORKS.map(([title, text], i) => `${i + 1}. ${title}. ${text}`).join('\n')}

## Who it's for

${USE_CASES.map(([title, text]) => `- ${title}: ${text}`).join('\n')}

## Games you can play during a call

${GAMES_HUB.intro}

${gameRules}

## Limits

- Meetings are peer to peer, so each room is capped at 6 people.
- A modern browser with camera and microphone access is required.

## Privacy

${PRIVACY.map(([heading, items]) => `### ${heading}\n\n${items.map((item) => `- ${item}`).join('\n')}`).join('\n\n')}

## FAQ

${faqText}

## Links

${links}
`)

console.log(`Pre-rendered ${pages.length} pages and wrote sitemap.xml, robots.txt, llms.txt and llms-full.txt`)

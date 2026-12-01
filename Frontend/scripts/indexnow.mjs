// Tells Bing, Yandex, Seznam and other IndexNow engines that the site changed, so they recrawl
// within hours instead of weeks. Bing's index also feeds ChatGPT search, Copilot and DuckDuckGo.
// Run after a deploy has finished:  npm run indexnow
// The key is public by design: IndexNow checks that ${SITE.url}/<key>.txt contains it.
import { SITE } from '../src/content/site.js'

const KEY = 'bc723ff332e8cb504dcfb08bd0a7663c'

const sitemap = await fetch(`${SITE.url}/sitemap.xml`).then((response) => {
  if (!response.ok) throw new Error(`Could not fetch the live sitemap: HTTP ${response.status}`)
  return response.text()
})
const urlList = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1])

const response = await fetch('https://api.indexnow.org/indexnow', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
  body: JSON.stringify({ host: new URL(SITE.url).host, key: KEY, keyLocation: `${SITE.url}/${KEY}.txt`, urlList }),
})

// 200 = accepted, 202 = accepted and the key is still being verified.
console.log(`IndexNow: HTTP ${response.status} for ${urlList.length} URLs`)
if (response.status >= 400) {
  console.error(await response.text())
  process.exitCode = 1
}

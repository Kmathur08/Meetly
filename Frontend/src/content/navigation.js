// Links shared by the landing page and the pre-rendered content pages.
import { SITE } from './site'

export const NAV_LINKS = [
  ['/#features', 'Features'],
  ['/#how-it-works', 'How it works'],
  ['/games', 'Games'],
  ['/#faq', 'FAQ'],
]

export const FOOTER_LINKS = [
  ['/#features', 'Features'],
  ['/games', 'Games'],
  ['/#how-it-works', 'How it works'],
  ['/#faq', 'FAQ'],
  ['/privacy', 'Privacy'],
  [SITE.github, 'GitHub'],
]

// Breadcrumb trails, shared with the BreadcrumbList structured data in prerender.mjs.
export const crumbsFor = {
  hub: () => [['/', 'Home'], ['/games', 'Games']],
  game: (guide) => [['/', 'Home'], ['/games', 'Games'], [`/games/${guide.slug}`, guide.name]],
  privacy: () => [['/', 'Home'], ['/privacy', 'Privacy']],
}

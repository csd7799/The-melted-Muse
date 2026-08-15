/**
 * `@tmm/seo` — public surface.
 *
 * Roadmap **E10**, §24, §25.1–§25.3, §9.3 and gap **G9**. Pure, zero
 * dependencies, no clock, no network.
 *
 * The storefront's `app/sitemap.ts`, `app/robots.ts`, OG route and page
 * `generateMetadata` functions call this; the backend's admin redirect endpoints
 * call it too. One rule, two surfaces — which is the point, because a redirect
 * validated in the admin and resolved differently by the storefront is a rule
 * that exists twice and therefore does not exist.
 */

export {
  DESCRIPTION_ADVISORY_LENGTH,
  DESCRIPTION_MINIMUM_USEFUL_LENGTH,
  METADATA_SOURCES,
  PAGE_KINDS,
  TITLE_ADVISORY_LENGTH,
  deriveDescription,
  deriveProductTitle,
  metadataWarnings,
  resolveMetadata,
  robotsFor,
  type MetadataLayers,
  type PageKind,
  type RobotsDirective,
} from './metadata.ts'

export {
  CRAWL_DISALLOW,
  MAX_URLS_PER_SITEMAP,
  SITEMAP_SEGMENTS,
  paginateSegment,
  renderRobotsTxt,
  renderSitemap,
  renderSitemapIndex,
  type SitemapSegmentName,
} from './sitemap.ts'

export {
  MAX_REDIRECT_HOPS,
  assertStorable,
  flatten,
  resolveRedirect,
  withQuery,
  type RedirectResolution,
} from './redirects.ts'

export {
  MAX_INTERNAL_LINKS,
  MIN_LINK_SCORE,
  UBIQUITOUS_TOPIC_SHARE,
  chooseInternalLinks,
  orphanTargets,
  type InternalLink,
  type LinkTarget,
} from './linking.ts'

export {
  OG_IMAGE_HEIGHT,
  OG_IMAGE_WIDTH,
  OG_SAFE_AREA,
  OG_TEMPLATES,
  OG_TITLE_MAX_LENGTH,
  ogImageParams,
  parseOgImageParams,
  type OgImageParams,
  type OgTemplate,
} from './og.ts'

export {
  SeoInputError,
  type MetadataSource,
  type Redirect,
  type ResolvedMetadata,
  type SitemapSegment,
  type SitemapUrl,
} from './types.ts'

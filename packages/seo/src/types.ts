/**
 * `@tmm/seo` — the shared vocabulary.
 *
 * Roadmap **E10**, §24, §25.1–§25.3 and §9.3. Pure data; the behaviour lives in
 * the four files beside this one.
 */

export type MetadataSource =
  | 'cms_override'
  | 'entity_field'
  | 'derived'
  | 'template_default'

/**
 * A resolved title and description, each carrying **which layer won**.
 *
 * The source is not diagnostics. G9's actual cost is an editor changing the
 * wrong field and seeing no effect; printing the winning layer beside the input
 * is what prevents that, and it only exists if resolution reports it.
 */
export type ResolvedMetadata = {
  readonly title: string
  readonly title_source: MetadataSource
  readonly description: string
  readonly description_source: MetadataSource
}

/** One URL in a sitemap. §25.1. */
export type SitemapUrl = {
  /** Absolute, canonical, no query string. */
  readonly loc: string
  /** ISO-8601. The real modification time, or omitted — never "now" as a filler. */
  readonly lastmod?: string
}

/** A named sitemap file, as `sitemap_index.xml` lists it. */
export type SitemapSegment = {
  readonly name: string
  readonly urls: readonly SitemapUrl[]
}

/** A stored 301/302 (§9.3, §25.1). */
export type Redirect = {
  /** Path only, leading slash, no origin, no query. */
  readonly from: string
  readonly to: string
  /** 301 unless there is a stated reason for 302 — see `redirects.ts`. */
  readonly status: 301 | 302
}

export class SeoInputError extends Error {
  override readonly name = 'SeoInputError'
}

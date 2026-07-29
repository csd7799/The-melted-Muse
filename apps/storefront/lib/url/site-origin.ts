/**
 * The site's own origin, in one place.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS IS A FUNCTION AND NOT A CONSTANT
 *
 * `process.env` read at module scope is inlined by Next at build time, which
 * bakes the build machine's configuration into the artefact and makes the same
 * build undeployable to two environments. Read at call time it follows the
 * process it is running in.
 *
 * THE FALLBACK IS THE LIVE DOMAIN, NOT LOCALHOST
 *
 * A misconfigured deploy that emits the real host is a far smaller problem than
 * one emitting an address that resolves nowhere — a canonical tag or a JSON-LD
 * `url` pointing at `localhost` is worse than useless to a crawler.
 *
 * The consequence is that preview and staging MUST set
 * `NEXT_PUBLIC_SITE_ORIGIN`; leaving it unset there makes preview pages
 * advertise production as their canonical (§17.1, G12).
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * Two callers had this expression written out separately — `layout.tsx` for
 * `metadataBase` and the PDP for its structured data — and they had already
 * drifted: the PDP hard-coded the production host, so a preview deployment
 * emitted production URLs inside its Product and BreadcrumbList markup while
 * its `<link rel="canonical">` correctly described itself.
 */
export function siteOrigin(): string {
  return process.env['NEXT_PUBLIC_SITE_ORIGIN'] ?? 'https://themeltedmuse.in';
}

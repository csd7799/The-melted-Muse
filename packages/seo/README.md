# `@tmm/seo`

The content-surface rules from **Website Planning Document v6.0** §24, §25.1–§25.3 and §9.3,
implemented as roadmap epic **E10**. Closes gap **G9**.

Pure, zero-dependency, no clock, no network. Called from both sides: the storefront's `sitemap`,
`robots`, OG route and `generateMetadata`, and the backend's admin redirect endpoints. One rule, two
surfaces — because a redirect validated in the admin and resolved differently by the storefront is a
rule that exists twice and therefore does not exist.

## What it holds

| Area | § | Entry points |
|---|---|---|
| **The G9 precedence rule** | G9, §25.3, §27.1, §28.1 | `resolveMetadata`, `metadataWarnings`, `METADATA_SOURCES` |
| **Derivations** | §6.4a | `deriveProductTitle`, `deriveDescription` |
| **Robots directives per page kind** | §25.1 | `robotsFor`, `PAGE_KINDS` |
| **Segmented sitemaps and robots.txt** | §25.1 | `paginateSegment`, `renderSitemap`, `renderSitemapIndex`, `renderRobotsTxt` |
| **Admin-managed redirects** | §9.3, §25.1 | `resolveRedirect`, `assertStorable`, `flatten` |
| **Automated internal linking** | §25.3 | `chooseInternalLinks`, `orphanTargets` |
| **Dynamic OG images** | §25.3, §22 | `ogImageParams`, `parseOgImageParams`, `OG_SAFE_AREA` |

## G9, resolved

Two editors, one `<title>`. The precedence, in order, is **CMS override → entity field → derived →
template default**, and the reasoning is in the header of [`src/metadata.ts`](src/metadata.ts). Two
properties make it safe to hand to two people:

- **An override must be deliberate.** Whitespace is not an override and neither is an empty string.
  A CMS field somebody opened and closed must not blank a product's title.
- **The winning layer is reported.** `title_source` exists so the admin can print *"this comes from
  the CMS override"* beside the input. G9's real cost is not that the wrong layer wins — it is that
  nobody can tell which one did, so the fix goes in the wrong field and appears to do nothing.

## Four decisions worth reading before changing this

1. **Nothing is silently truncated** except an OG card title, which is a fixed-size box rather than
   text a person reads in full. A long `<title>` gets a warning; the cut belongs to whoever wrote it.
2. **`lastmod` is omitted rather than invented.** A sitemap stamped with the build time tells Google
   the whole catalogue changed on every deploy, and Google learns to ignore the field.
3. **301 is the default and 302 needs a reason.** Defaulting to 302 "to be safe" is the more common
   and more expensive mistake: it passes no signal, so a renamed product starts from nothing.
4. **The OG endpoint takes a media key, never a URL.** A URL parameter would make it a free image
   host on the brand's own domain, served under the brand's Open Graph tags.

## Running the tests

```bash
node --test --experimental-strip-types packages/seo/src/*.test.ts
```

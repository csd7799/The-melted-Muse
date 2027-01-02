# E3 — the storefront, page by page

**Status: CODE LANDED, GOAL NOT DEMONSTRATED.** Every page §9.2's inventory marks Phase 1 now
exists and renders, the §10.1a homepage order ships behind its flag, and §9.3's redirect table is
real. What has **not** happened is the run: `Migration20260808120000` has never touched Postgres,
`GET /store/listing` has never served a request, and no browser has loaded `/shop`. §7.1's rule is
that an epic is done when its goal demonstrably holds, not when its tasks are ticked. §6 below is
the list.

**Updated 2026-08-08:** two items on that list have since been done. `next build` now compiles and
`npm run check:budgets` passes with every route inside its §29.2 budget — see §7. The rest stand.

**Roadmap task:** `IMPLEMENTATION_ROADMAP.md` E3 — *"Home per the §10.1a revised order, Phase 1
sections only, max eleven; both orderings behind a flag (I9). Shop / category / collection with
faceted filters and canonical rules (§9.3, §25.1). **PDP** — the full §12.1 Phase 1 zone list, in
order. Cart (§18.1), checkout (§18.2), order confirmation, account (§18.3 Phase 1 rows). About,
contact, FAQ, policy pages (§9.2). URL structure and slug immutability with DB-stored 301s (§9.3).
Structured data: Product+Offer, BreadcrumbList, Organization, WebSite+SearchAction (§25.2 Phase 1)."*
**Improvement:** I9 — both homepage orders behind a flag.
**Sprints:** S1 (PDP, landed earlier) through S5.

---

## 1. What was actually missing

The PDP landed in S1 and was verified end to end. Everything else in E3 was one of three things.

**The homepage was a scaffold that said so.** `app/page.tsx` opened:

> *"Placeholder home page. Exists to prove the token pipeline end to end — TypeScript tokens → CSS
> custom properties → Tailwind v4 theme → a rendered utility class."*

and closed with a paragraph reading *"Storefront scaffold. The design system is wired; the §5.4
component library is next."* It was honest and it was the site's front door.

**There were no listing pages at all.** Not a thin version — none. `/shop`, `/candles`,
`/collections/bestsellers` and `/gifts/birthday` all 404'd, and three shipped surfaces already
linked to them: §9.1's primary navigation since E1, §12.1's tappable occasion tags on the PDP, and
`LAUNCH_COLLECTIONS` in `@tmm/catalogue`, which has defined `bestsellers` and `gifts-under-1000` as
automatic collections since Sprint 0. The rules for what belongs in a collection existed, tested, with
nothing rendering them.

**§9.3's redirect table was a note in a file header.** `lib/url/routes.ts` said so directly:

> *"Slug immutability (§9.3: 'once published, a slug never changes silently. Renaming creates a 301
> redirect, stored in the database') is the other half of this and is a backend concern — the
> redirect table is a later E3 task. This file is the read side."*

So the storefront could *build* a URL correctly and had no way to honour one it had already
published. §9.3 calls URLs "permanent contracts with Google"; half of that contract was unenforced.

---

## 2. Where it lives now

Twenty-six new pages, in four route groups that mirror §9.3's URL contract exactly — §4.1's point being
that a URL change is then a folder move and nothing else.

| Route | § | What it is |
|---|---|---|
| [`(marketing)/page.tsx`](../../apps/storefront/app/(marketing)/page.tsx) | §10 | Home, rendered by mapping a section order |
| [`(catalogue)/shop`](../../apps/storefront/app/(catalogue)/shop/page.tsx) | §9.2 | All products |
| [`(catalogue)/[category]`](../../apps/storefront/app/(catalogue)/[category]/page.tsx) · [`[subcategory]`](../../apps/storefront/app/(catalogue)/[category]/[subcategory]/page.tsx) | §9.3 | `/candles`, `/candles/soy-candles` |
| [`(catalogue)/collections/[slug]`](../../apps/storefront/app/(catalogue)/collections/[slug]/page.tsx) | §11.2 | Automatic and manual collections |
| [`(catalogue)/gifts/[occasion]`](../../apps/storefront/app/(catalogue)/gifts/[occasion]/page.tsx) · [`for/[recipient]`](../../apps/storefront/app/(catalogue)/gifts/for/[recipient]/page.tsx) | §25.4 | Occasion and recipient landing pages |
| [`(commerce)/cart`](../../apps/storefront/app/(commerce)/cart/page.tsx) · [`checkout`](../../apps/storefront/app/(commerce)/checkout/page.tsx) · [`order/[id]`](../../apps/storefront/app/(commerce)/order/[id]/page.tsx) | §18.1, §18.2 | The commerce path |
| [`(account)/account/*`](../../apps/storefront/app/(account)/account/layout.tsx) | §18.3 | Four Phase 1 rows |
| [`(marketing)/about`](../../apps/storefront/app/(marketing)/about/page.tsx) · [`contact`](../../apps/storefront/app/(marketing)/contact/page.tsx) · [`faq`](../../apps/storefront/app/(marketing)/faq/page.tsx) · five policies | §9.2, §30.4 | Content and legal |
| [`middleware.ts`](../../apps/storefront/middleware.ts) | §9.3 | Stored 301s, applied before every page request |

Two backend routes feed them: [`GET /store/listing`](../../apps/backend/src/api/store/listing/route.ts)
and [`GET /store/redirects`](../../apps/backend/src/api/store/redirects/route.ts), plus the
[`redirect`](../../apps/backend/src/modules/catalogue/models/redirect.ts) table and
[`Migration20260808120100`](../../apps/backend/src/modules/catalogue/migrations/Migration20260808120100.ts).

---

## 3. Four decisions worth knowing

**Every filter is an anchor, and the facet panel ships zero JavaScript.**
`TECHNICAL_ARCHITECTURE.md` §12 already put filter state in URL search params — "shareable,
back-button correct, indexable per §9.3's canonical rules, and it costs zero JavaScript". Honouring
the last clause is what shapes [`facet-panel.tsx`](../../apps/storefront/features/catalogue/facet-panel.tsx):
real checkboxes need a form and a submit or a client component and a router push, and either puts
the most complex interaction on a category page inside §29.2's 150 KB budget. The cost is paid in
accessibility work rather than avoided — a link is not a checkbox, so each one's accessible name says
what activating it *does* ("Birthday — remove this filter, 14 products") and the tick is
`aria-hidden`. The only client component on a listing page is the mobile bottom sheet, and it holds
one boolean.

**One state has exactly one URL, and it is a test.** `?occasion=birthday,anniversary` and
`?occasion=anniversary,birthday` are the same page; left alone they are two URLs, two cache entries,
two crawls and duplicate content — and which one a customer produces depends on the order they
ticked the boxes. [`facets.ts`](../../apps/storefront/features/catalogue/facets.ts) normalises on
parse, and `serialiseFacets(parseFacets(x))` is asserted idempotent. Every internal link is built by
`facetHref`, so if that property holds, no two internal links can point at two spellings of one page.
Everything in §4 of the canonical rules rests on it.

**Page two canonicalises to itself; a filtered view does not.** §25.1 says filtered and sorted views
canonicalise to the base category, and pagination is neither. Sending page 7 to page 1 makes every
product below the first twenty-four reachable only from a page that has declared itself a duplicate,
which is how the tail of a catalogue leaves the index — and §25.1's very next line asks for
"crawlable links on paginated category pages". Filtered views get `noindex, follow` on top of the
canonical: a facet UI generates thousands of combinations, and `follow` is what keeps the directive
from orphaning the products that only appear under a narrow filter.

**A facet count excludes its own group's selection.** When "Birthday" is ticked, the number beside
"Anniversary" has to answer *"how many if I tick this as well"*. Counted the obvious way every other
option in the group reads zero the moment one is chosen, and a checkbox group behaves like a radio
button that also lies about its numbers. This is computed in the backend route, over the whole result
set rather than over the visible page — deriving it from twenty-four rendered tiles is the standard
way a filter reports "3" and returns 60.

---

## 4. Two resolvers for one rule, found by finishing

E3 and E9 were built in parallel, and both built a redirect resolver: this epic's, under the
storefront's own `lib/redirects/` directory, and E9's
[`packages/seo/src/redirects.ts`](../../packages/seo/src/redirects.ts). Only the second still exists,
which is why it is the only one with a link.

This repository says what that costs in three separate places — *"a rule with two implementations
has two behaviours"* — and it is worse here than in most, because the two sit on opposite sides of
one table. The admin validates a redirect at write time with `assertStorable`; the middleware serves
it at read time. Different loop detection means **the admin can store a rule the middleware refuses
to follow**, and nobody finds out until a renamed product stops redirecting.

**The package won**, and not only because a pure package is the right home. Its rules are better
reasoned: it takes the **weakest** status in a chain, so collapsing `301 → 302` yields 302 and never
turns a reversible decision irreversible — the storefront copy took the final hop's status, which
gets that backwards. It also reports a loop as a named path rather than as an absent answer, which is
what an admin health check needs.

Two things moved *into* it rather than being lost:

- **`withQuery`.** Without it, `/old-slug?utm_source=whatsapp` lands on a bare `/new-slug` and the
  campaign attribution for every link already sent out is gone — which is precisely the traffic a
  redirect exists to protect.
- **Case-insensitive matching.** `normalisePath` now lower-cases. The `redirect` table CHECKs
  `from_path = lower(from_path)` so every row is lower-case, but a request arrives with whatever was
  typed or pasted, and `/Products/Vanilla-Rose` is the same dead URL as its lower-case twin.

**The migration narrowed to match.** Its first draft permitted `https?://` in `to_path` for "a page
that has genuinely moved off-site". `assertStorable` refuses exactly that and `resolveRedirect`
normalises a destination as a path, which would mangle one — a column that accepts a value the
validator rejects and the resolver corrupts is a column with three opinions. The `CHECK` is now
site-relative, agreeing with the code that reads it.

---

## 5. What is deliberately not done

**The newsletter and contact pages ship channel links, not forms.** §9.2 lists a form on both. There
is nowhere for a submission to go — §23's messaging tier is E10 and `consent_record` (§30.3) is
specified but not built — and a form posting to an endpoint that discards the message shows *"thank
you, we will be in touch"* to a customer who will not be contacted. On the contact page the people
most likely to use it are the ones with a problem, so the failure lands on exactly the customers who
can least afford it. It also collects personal data with no consent record behind it, which is a
§30.3 problem rather than a missing feature.

**Colour and size are not facets**, though §13.1 lists them. Both are variant option values in the
engine: free text, per product, with no closed vocabulary. A facet built on free text ships as
"Amber", "amber" and "Amber glass" — three facets, one jar. The fix is a normalised option-value
vocabulary in E2, not a `toLowerCase()` in the storefront, and they arrive with Meilisearch's facet
distribution in E9, which is where §13.1 specifies these facets come from in the first place.

**The homepage reviews section renders nothing.** §10.1 wants "three or four reviews with
photographs"; there is no review data until E10. Writing plausible ones is the failure §6.5 names for
the press strip — *"an empty or invented press strip is the fastest way to look untrustworthy"* — and
§25.2 makes it a manual-action risk on top. The section returns `null` and the page drops it, the
same rule the PDP applies to its five unmodelled zones. It stays in the order list so that the day
E10 lands it appears in the right place.

**`ItemList` and `FAQPage` structured data are not emitted.** Both are §25.2 **Phase 2**. `ItemList`
would disagree with the visible grid the first time a facet is applied, and `FAQPage` markup that
drifts from the rendered answers is the same manual-action risk. [`faq.ts`](../../apps/storefront/lib/content/faq.ts)
exists so that when it is added there is one source for both.

**`/journal` and `/corporate` still 404** from the primary navigation. Both are Phase 2 in §9.2 and
the links predate this work. `/craft` and `/returns` were fixed instead — to `/about#craft` and
`/refunds#returns` — because neither has a Phase 2 page planned at all, and §9.2 gives each a
*section* of a page rather than a page. `primary-nav.test.ts` was widened to allow a fragment while
still checking its shape, on the grounds that §9.3 governs the address a server resolves and a
crawler indexes, and a fragment is neither.

---

## 6. What must be executed before this is ✅

Nothing below has been run.

1. **Apply `Migration20260808120000`.** Confirm the `redirect` table, its partial unique index on
   `from_path`, and all four `CHECK`s — in particular that `status_code = 307` is rejected, that
   `from_path = to_path` is rejected, and that an absolute `to_path` is now rejected.
2. **Seed a redirect and follow it.** Insert `('/products/old-slug', '/products/amber-oud-soy-candle',
   301)`, request the old path, and confirm a single 301 to the new one — not two hops, and with
   `?utm_source=test` preserved.
3. **Prove the middleware's TTL and its failure mode.** Add a second row and confirm it takes effect
   within five minutes. Then stop the backend and confirm the storefront still serves every page,
   rather than 500ing on a redirect lookup for a URL nobody requested.
4. **Hit `GET /store/listing` for each scope.** `?scope=shop`, `?scope=category&category=candles`,
   `?scope=collection&collection=bestsellers`, `?scope=gift&scope_dimension=occasion&scope_value=birthday`.
   An unknown category and an unknown collection must both 404; a filter matching nothing must be a
   200 with an empty product list.
5. **Check the facet counts against the database by hand.** This is the one number in E3 most likely
   to be quietly wrong, and the exclusion rule in §3 is exactly what a review cannot verify. Tick one
   occasion and confirm the counts beside the *other* occasions are "how many if I also tick this".
6. **Walk the listing pages in a browser with JavaScript disabled.** Every filter, every sort and
   every page link must work. That is the claim §3 makes and it is trivially falsifiable.
7. **Confirm the §10.1a flag.** Load the homepage, then set `TMM_HOME_SECTION_ORDER=original` and
   reload: the craft story must move from third to ninth and nothing else may move.
8. ~~**Run `next build` and `npm run check:budgets`.**~~ ✅ **Done 2026-08-08.** Both pass. Every one
   of the 32 mapped routes is inside its §29.2 budget; the listing pages measure 122.9 KB against
   150 KB and the PDP 136.5 KB against 190 KB. Getting there required fixing a route-type error in
   E9's `sitemap-[segment].xml` handler that had been breaking the build for the whole repository —
   see §8.
9. **Run axe over one page of each type.** §33.3's gate. The facet panel is the surface most likely
   to fail it, because it is a set of links dressed as checkboxes.

Until 1–9 are done, this is code that typechecks and passes unit tests, which is not the same claim.

---

## 7. What was verified

- **`npm test` — 1,736 of 1,736 pass**, 417 suites, including the worker tier that could not
  previously load.
- **`npm run build --workspace @tmm/storefront` — compiles, 37 routes.**
- **`npm run check:budgets` — every route inside its §29.2 JavaScript budget**, the first time that
  gate has ever run.
- **`npm run contracts:check` — clean.**
- **122 of those are E3's**, in eight suites: facets (35), §9.3 URL contract (19), redirect
  resolution, the §10.1a section order (15), §18.1 cart arithmetic (12), §18.3 account rows (5),
  the published policies (8), and the navigation contract.
- `scripts/check-references.test.ts` — **every cited path resolves**, after the two citations to the
  deleted resolver were corrected.
- Storefront `tsc --noEmit` — **no errors in any E3 file**. Six errors remain, all in in-flight E4/E9
  work: `(discovery)/search`, `(discovery)/gift-finder` and `lib/studio/studio-view.test.ts`.
- `tsc --build --force packages/seo` — clean after `withQuery` and the `normalisePath` change.

**Three assertions are worth naming, because each guards a rule that erodes silently:** §10.2's
eleven-section cap (a twelfth section fails CI and has to be argued for), §18.3's saved-payment-
methods row being `phase: null` rather than a number (a prohibition, not a backlog item), and
DECISIONS.md C7's cancellation ruling being present in the published policy — a state machine and a
policy that disagree is worse than either being wrong alone, because the customer relies on the
policy and the system obeys the code.

---

## 8. The build, and what the broken install was hiding

**This section reversed itself while E3 was being recorded, which is why it is worth reading.**

For most of this work `next build` would not run. `npm ci` emitted `TAR_ENTRY_ERROR` and left the
tree partly extracted — `caniuse-lite/data/features`, `next/dist/bin/next` (7,236 files missing from
that package alone), `@swc/helpers` and `bullmq` all absent or incomplete. The same fault is recorded
in §7 of [the E7 record](e7-cart-checkout-payments.md) and against `apps/workers` in §7.1 of the
roadmap.

**The install has since been repaired, and it was hiding a real defect.** With the tree intact the
build compiled and then failed type checking on
`app/sitemaps/[segment]/route.ts` — E9's file, breaking the build for the entire repository. Next
only treats a directory as dynamic when its *whole* name is `[param]`; `sitemap-` + `[segment]` +
`.xml` is a literal name, so `params` is `{}` and the declared `{ segment: string }` cannot be
satisfied. The handler now reads the segment from the request path, which keeps the URL shape §25.1
wants and stops lying to the type system.

Two further defects in the same file were found by fixing it, and both are **worse than the one that
broke the build**, because both were silent:

1. The `pages` segment listed `/policies/privacy` and four siblings. Every one 404s — E3 publishes
   the policies at the top level, because §9.2 and the footer put them there. It now derives them
   from `POLICIES`.
2. The `products` segment asked for `?per_page=60` and read `product.handle`. `GET /store/listing`
   takes `page_size` and returns `slug`, so the segment rendered as a valid, empty sitemap.

A build that cannot run is a gate that cannot fail, and all three of these had been sitting behind
one. **`apps/workers` now executes: 38/38 pass.**

---

## 9. Open questions this work did not close

**The `featured` sort is not the blend §11.3 asks for.** `defaultCollectionSort` in `@tmm/catalogue`
implements "a blend of bestseller rank and stock availability", and bestseller rank is order data
that E8 aggregates. Every product is handed `units_sold_in_window: 0`, so the sort degrades to
§11.2a's hero pin, then stock, then a stable id tie-break. That is defensible and it is not what
§11.3 specifies. It is named in the response's `provisional` array rather than in a comment, so a
merchandiser looking at an odd Bestsellers order can find the reason without reading the source.

**`published_at` falls back to `created_at`.** Medusa has no publish timestamp, so "New arrivals"
is wrong for exactly the products §11.2 describes — a festive drop prepared eight to ten weeks ahead
is created in August and published in October.

**§11.2's mood collections do not exist**, so the homepage's "shop by mood" tiles link to a filtered
`/shop`, which canonicalises away from itself. Each of §11.2's three mood rows groups several §21.2
values ("Cosy & warm" is `mood ∈ {warm, gourmand, woody}`), so there is no one-to-one collection to
point at, and inventing one would be authoring a merchandising decision from a homepage tile.

**The gift finder is an entry point, not the finder.** §13.2 calls it "the most valuable discovery
tool on the site". E9 owns the quiz; this section ships its three questions with real links behind
each answer, so an undecided visitor gets everything the finished finder would give them except the
state that carries an answer from step one into step two — which is the whole of E9's value.

---

## 10. Files

**New**

```
apps/storefront/app/(marketing)/            page.tsx, about, contact, faq, personalisation,
                                            shipping, refunds, privacy, terms,
                                            personalisation-policy
apps/storefront/app/(catalogue)/            shop, [category], [category]/[subcategory],
                                            collections/[slug], gifts, gifts/[occasion],
                                            gifts/for, gifts/for/[recipient]
apps/storefront/app/(commerce)/             cart, checkout, order/[id]
apps/storefront/app/(account)/account/      layout.tsx, page.tsx, orders, proofs,
                                            addresses, designs
apps/storefront/middleware.ts
apps/storefront/features/catalogue/         facets.ts + test, facet-panel, product-grid,
                                            sort-links, pagination, filter-drawer,
                                            listing-page, listing-route, entry-grid
apps/storefront/features/home/              section-order.ts + test, content.ts, sections/×9
apps/storefront/features/cart/              totals.ts + test, cart-line, free-shipping-bar,
                                            gift-options, actions.ts
apps/storefront/features/checkout/          checkout-form, order-summary, actions.ts
apps/storefront/features/account/           sections.ts + test, signed-out.tsx
apps/storefront/features/content/           policy-page.tsx
apps/storefront/lib/catalogue/              listing-view.ts, get-listing.ts
apps/storefront/lib/commerce/               cart-view.ts, get-cart.ts, get-order.ts
apps/storefront/lib/content/                policies.ts + test, faq.ts, contact-channels.ts
apps/storefront/lib/seo/structured-data.ts
apps/storefront/lib/flags.ts
apps/backend/src/api/store/listing/route.ts
apps/backend/src/api/store/redirects/route.ts
apps/backend/src/modules/catalogue/models/redirect.ts
apps/backend/src/modules/catalogue/migrations/Migration20260808120100.ts
```

**Changed**

```
apps/storefront/lib/url/routes.ts            shopPath, cart/checkout/account/order paths
apps/storefront/lib/catalogue/product-view.ts  ProductSummary.personalisable (§11.3's badge)
apps/storefront/features/navigation/primary-nav.ts   /craft → /about#craft, /returns → /refunds#returns
apps/storefront/features/navigation/primary-nav.test.ts   fragments allowed, and shape-checked
apps/storefront/.env.example                 TMM_HOME_SECTION_ORDER
apps/backend/src/modules/catalogue/{index,service}.ts   register Redirect
apps/backend/src/lib/rate-limit.ts           /store/listing bucket
packages/seo/src/redirects.ts                withQuery; normalisePath lower-cases
packages/seo/src/{index.ts,redirects.test.ts}
scripts/check-bundle-budgets.mjs             3 route budgets → 32
```

**Deleted**, under apps/storefront/ — written without the prefix because these paths no longer
resolve, and a citation checker is right to say so:

```
app/page.tsx        the scaffold homepage
lib/redirects/      the duplicate resolver — see §4
```

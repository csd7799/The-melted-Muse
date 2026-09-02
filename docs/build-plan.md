# The build plan, in the ten phases you asked for

Written 2026-09-03 against `09ad3cc`. This takes the ten-phase plan you shared and
maps it onto what is already built, phase by phase, so the plan describes *this*
project rather than a fresh one.

A presentation copy is published at
<https://claude.ai/code/artifact/2452dea1-21d4-4e50-8e0b-2f8178bb2285>. **This
file is canonical** — if the two disagree, this one is right.

It supersedes nothing. `IMPLEMENTATION_ROADMAP.md` stays the detailed record of
why each piece is shaped the way it is; this is the same work expressed in your
phases, with an honest cost against each.

## The short version

**Four phases are finished** — Foundation, Brand UI, Cart and now SEO, two of
them to a higher standard than the plan specifies. **Three are part-built**:
Products, Orders and Admin all have real work behind them. **Two have not
started**: Razorpay and the security audit.

**One phase — the database — is the only genuine conflict**, and it is a restart
rather than a refactor. Every other phase on the list is indifferent to how you
settle it.

So the plan is not wrong. It is mostly already true, and the part of it that is
new to this project is the part worth spending on.

## Phase by phase

| # | Phase | State | What is actually left |
|---|---|---|---|
| 1 | Foundation | ✅ Done, differently | 6 placeholder routes; `shadcn/ui` is the conflict |
| 2 | Brand UI | ✅ Done, deeper | Homepage sections beyond the hero |
| 3 | Database | ⚠️ **Conflict** | Supabase vs Medusa — the one real decision |
| 4 | Products | 🟡 Half | `/shop` listing, search, filters, sort |
| 5 | Cart | ✅ Done | — |
| 6 | Razorpay | ❌ Not started | A build, not a config line. See R1 |
| 7 | Orders + account | 🟡 Quarter | `/account/*`, auth topology (D6) |
| 8 | Admin | 🟡 Free version exists | Custom admin is weeks; Medusa's is today |
| 9 | SEO | ✅ Done | Open Graph image needs a photograph; sitemap needs the slug endpoint |
| 10 | Security audit | ❌ Not started | Do it last, as the plan says |

### Phase 1 — Foundation ✅ done, with one conflict

Next.js App Router, TypeScript with `ignoreBuildErrors: false`, Tailwind 4, a
modular workspace, `SiteHeader`/`SiteFooter`, mobile navigation — all built. The
storefront builds clean and deploys to Vercel today.

**Missing:** `/shop`, `/account`, `/about`, `/contact`, `/candle-care`, `/admin`.
Five routes exist: `/`, `/products/[slug]`, `/cart`, `/checkout`, `/order/[id]`.

**The conflict is `shadcn/ui`.** This project has `@tmm/ui` instead — fourteen
components, each with a Storybook story, built on `@tmm/design-tokens`. That is
not a preference; the token layer measures its own contrast ratios in
`contrast.test.ts`, and it caught a real bug: §5.1's amber measures 2.93:1
against cream, below the 3:1 floor, so it fails as a border or an icon. The
palette now carries `amber` for decoration and `amberDeep` for anything that must
be *perceived*. `shadcn/ui` would not have found that, because it ships
components rather than measured values.

Swapping to `shadcn/ui` means rewriting fourteen tested components into untested
ones and re-deriving that finding. **Recommend: keep `@tmm/ui`.** Everything else
in Phase 1 is done.

### Phase 2 — Brand UI ✅ done, deeper than asked

The design system exists as code, not as a description: typography scale,
spacing, radii, shadows, motion, and every colour with its measured ratio. Buttons,
cards, product cards, badges, form fields, toasts, empty states, skeletons and
error states are all built and story-covered.

**Missing:** the homepage is a shell. The plan lists eleven sections (hero,
collections, best sellers, shop-by-mood, brand story, reviews, gift, social,
newsletter). Most need copy and photographs that do not exist yet — see the
external dependencies at the end.

### Phase 3 — Database ⚠️ the one real decision

**This is the only place your plan and this codebase genuinely disagree**, and it
is worth reading slowly because it is expensive in both directions.

Your plan says Supabase Postgres + Supabase Auth + RLS policies. This project runs
Medusa v2 on Postgres 16, with authorization in `@tmm/rbac` and server-side route
guards rather than RLS.

The entity list in your plan — products, orders, coupons, reviews, wishlists and
the rest — Medusa already provides, along with four custom modules this project
added: `catalogue` (the §7.1 publish gate, collection rules), `compliance`
(append-only stock ledger, outbox, idempotency keys), `order-lifecycle` (the
§43.3 state machine) and `personalisation`.

**What switching to Supabase actually costs.** Supabase is a database and an auth
service. It is not a commerce engine. Choosing it means writing, from scratch:
cart merging, inventory reservation under concurrency, order state transitions,
payment retry handling, refunds, tax, and the checkout flow itself. Your plan
allots one phase each to "Cart" and "Razorpay"; those are the two hardest things
in commerce, and Medusa is the reason they are not on the critical path here.

`ADR 0001` chose Medusa for a specific reason worth repeating: four of your own
planning document's non-negotiables live *inside* checkout —

- capacity-gated delivery dates (§21.4, §38.2)
- COD rules by order value and pincode (§20.1), named as a top-three margin risk
- the hide-invoice flag for gifting (§8.1)
- server-computed personalisation pricing (§27.2)

Each is native work on Medusa and bespoke work on Supabase.

**The timing.** ADR 0001 says a change after Sprint 3 is a restart, not a
refactor. Sprint 1 closed; Sprint 2 is next. **This is the last cheap moment to
switch, and it is still not cheap** — roughly the four custom modules, the
checkout, and 659 passing tests.

**Recommend: keep Medusa.** The plan's Supabase choice is a sensible default for a
project with no backend. This project has one, and it was chosen against your own
requirements rather than in ignorance of them. If you want Supabase specifically
for its Auth — a fair reason — that is Phase 7's D6 question and can be answered
on its own without moving the database.

### Phase 4 — Products 🟡 half done

The PDP is done and verified end-to-end in Sprint 1: fifteen zones, real data
through `GET /store/product-page/:handle`, an unknown slug 404s, and the five
zones with no data behind them remove themselves rather than render empty frames.

**Missing:** the `/shop` listing entirely — grid, category and collection filters,
search, sorting, pagination, mobile filters. This is real, well-scoped work and it
does not depend on Phase 3's outcome.

### Phase 5 — Cart ✅ done

Add, remove, quantity, inventory validation, subtotal, and an order that can be
placed. Prices are computed server-side from the database; the browser's numbers
are never trusted, which is the thing your plan is right to put in capitals.

### Phase 6 — Razorpay ❌ not started, and harder than the plan assumes

Your plan treats Razorpay as configuration. On Medusa v2 it is a build: there is
no official v2 provider, so it is either a community provider whose v2 support
needs verifying against 2.18, or writing one against Medusa's payment interface.
The estimate differs by about a week between those answers, which is why it wants
a spike before it is scheduled.

**COD works today** with no new code — the system payment provider is registered
by default. §20.1 treats COD as the primary Indian tender rather than a
concession, so launching on COD and adding Razorpay behind it is a real option
that removes a weeks-long KYC dependency from the critical path.

### Phase 7 — Orders and accounts 🟡 quarter done

`/order/[id]` exists. `/account`, `/account/orders`, `/account/addresses`,
`/account/profile` do not, and neither does registration, login or password reset.

The open question is **D6, auth topology** — and this is where Supabase Auth is
genuinely worth considering on its own merits, separately from Phase 3.

### Phase 8 — Admin 🟡 a free version already exists

Medusa ships an admin dashboard, and `DECISIONS.md` D5 chose to extend it in place
rather than build a custom one. It already does products, inventory, orders and
customers — your MVP list.

Your plan's custom `/admin` is weeks of work to replace something that exists.
**Recommend: use Medusa's admin to launch**, and build custom screens only where
the stock one genuinely cannot express something.

### Phase 9 — SEO ✅ done

I had this down as "not started" in the first draft of this document and that was
wrong — it is the best-covered of the remaining phases, and the correction is
recorded rather than quietly fixed.

**Already there.** The PDP emits `Product`, `Offer`, `AggregateRating` and
`BreadcrumbList` structured data, a canonical URL, and Open Graph tags. The root
layout sets `metadataBase` from the environment (so a preview describes itself
rather than production), a title template that appends the brand without every
page remembering to, a description, and a referrer policy. Cart, checkout and the
order page each carry their own metadata. §9.3's URL rules are implemented and
tested in `lib/url/routes.ts`.

**Built in `913f95b`,** which was the gap: `robots.ts`, `sitemap.ts`,
`Organization` structured data in the root layout, and metadata on the homepage —
the one route that was inheriting the layout's defaults without a canonical of
its own. Verified in the built output rather than asserted: both routes prerender
static, the organisation block is in the server payload rather than
script-injected, and `/` emits one canonical and an untemplated title.

**Two things remain, and neither is a code problem.**

The sitemap lists no products yet. `getPublishedSlugs()` returns nothing outside
fixture mode because no endpoint enumerates the published catalogue — the same
gap that stops the PDP being prerendered at build time. It calls that function
rather than hard-coding the nine fixture slugs, so products appear the day the
endpoint lands with no change to the file; running it in fixture mode yields all
nine today.

There is no Open Graph image, because there is no photograph to point at. A tag
naming a file that does not exist produces a broken preview card, which is worse
than the domain-name card a shared link falls back to. It lands with the brand
photography.

**Still outstanding for Search Console**, and yours rather than mine: verify the
domain, submit `https://themeltedmuse.in/sitemap.xml`, and set
`NEXT_PUBLIC_SITE_ORIGIN` on every preview environment — left unset, a preview
advertises production as its canonical.

### Phase 10 — Security audit ❌ not started

Correctly placed last. Worth noting that several of its items are already
enforced: prices are server-side, the contract test forbids a price or discount in
any request body, the stock ledger is append-only by database trigger, and RBAC is
tested. The audit is still needed; it will not be starting from nothing.

## What I recommend, and the order

Keep the architecture. Adopt your plan's **phase ordering and scope** for what
remains, because the ordering is good and the current roadmap's epic numbering is
harder to talk about.

1. ~~**Phase 9 — SEO.**~~ ✅ Done in `913f95b`. What is left of it needs a photograph and a backend endpoint, not development time.
2. **Phase 4 — `/shop`.** The catalogue has no front door. Also independent.
3. **Phase 6 — the Razorpay spike.** Decide build-vs-adopt before it is scheduled. Launch-on-COD stays the fallback.
4. **Phase 7 — accounts**, once D6 is answered. Supabase Auth is a live candidate here.
5. **Phase 8 — Medusa admin**, extended where needed rather than rebuilt.
6. **Phase 10 — the audit**, last, as you have it.

Phases 1, 2, 3 and 5 need no further work unless you overrule the Phase 3
recommendation.

## What is not a code problem

Three chains start outside the development team, and they are the honest schedule
risk:

- **Photographs.** Fifty-five slots hold generated placeholders reading PLACEHOLDER. `npm run photos:check` lists what is outstanding. No amount of code closes this.
- **Brand copy.** The homepage sections, the brand story, and the product descriptions in Phase 2.
- **Accounts.** Neon, Render, Cloudflare R2 and Razorpay. Razorpay live keys need business KYC, measured in weeks, and it is the only one with a queue in front of it — start it first. See `docs/backend-to-production.md`.

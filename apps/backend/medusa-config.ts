import { loadEnv, defineConfig } from '@medusajs/framework/utils'

loadEnv(process.env.NODE_ENV || 'development', process.cwd())

module.exports = defineConfig({
  projectConfig: {
    databaseUrl: process.env.DATABASE_URL,
    http: {
      storeCors: process.env.STORE_CORS!,
      adminCors: process.env.ADMIN_CORS!,
      authCors: process.env.AUTH_CORS!,
      jwtSecret: process.env.JWT_SECRET,
      cookieSecret: process.env.COOKIE_SECRET,
    }
  },
  modules: [
    // Compliance — audit_log and stock_ledger, both append-only (I10, §27.2,
    // §21.4). Seeded from day one deliberately: an audit trail added later has
    // a period of history that cannot be explained.
    {
      resolve: "./src/modules/compliance",
    },
    // Order lifecycle — §43.3's state machine, owned by us (D4). The engine
    // keeps payment_status and fulfilment_status; operations live here, written
    // only through POST /admin/orders/:id/transition.
    {
      resolve: "./src/modules/order-lifecycle",
    },
    // Catalogue — E2. The five things §28.1 needs that the engine has no concept
    // of: §7.1's named shot slots and their publish gate, §21.2's dimensioned
    // tags, §11.2's stored collection rules, §21.3's bundle components, and
    // §21.4's atomic stock reservation. Everything else about a product stays in
    // Medusa (§26.2).
    {
      resolve: "./src/modules/catalogue",
    },
    // Personalisation — E4.1, §28.2. personalisation_template,
    // personalisation_area, design, design_asset. Persistence only: the
    // constraint engine (E4.2), the server-side pricing (E4.6) and the print
    // geometry all live in @tmm/personalisation-core, pure and tested without a
    // database — §41.1 calls the studio "the most likely source of overrun in
    // this project", and that is the half which must be right.
    {
      resolve: "./src/modules/personalisation",
    },
    // Delivery — E6, gap G3. The inputs behind `@tmm/delivery-promise`:
    // pincode serviceability, courier transit, the §21.4 capacity calendar,
    // §36.1's cut-offs and §38.2's festive dates. The engine was built in
    // Sprint 0 and had nowhere to read from; this module is where its numbers
    // now live, instead of in a storefront constant.
    {
      resolve: "./src/modules/delivery",
    },
    // Payments — E7. cod_risk_rule (§20.1's only input that learns),
    // payment_attempt (the correspondence a signed webhook has to resolve, plus
    // the amount frozen at session creation) and recovery_link (§18.2's single-
    // purpose expiring token, hash stored, never the token). Medusa keeps
    // `payment` and `payment_collection` — §5.1 — and the rules live in
    // @tmm/checkout and @tmm/payments, pure and tested without a database or a
    // Razorpay account.
    {
      resolve: "./src/modules/payments",
    },
    // Proofing and production — E5, §5.3. `proof` with its frozen
    // `design_snapshot` (E5.1, and §28.2's reason: editing a template must never
    // rewrite history), the signed single-purpose approval token (E5.6), D3's
    // typed `production_artefact` and the manual `digitising_task` no renderer
    // can replace (E5.3), §27.3's mandatory print-file access log (E5.9),
    // §36.3's QC checklist as data, and §37.3's escalation. The rules are in
    // @tmm/proofing, pure and tested without a database; this module is their
    // persistence plus the two things a pure package cannot hold — the token
    // HMAC and the serialisation of artefact versions.
    //
    // Registered after `delivery` on purpose: `production_capacity` (E5.10) lives
    // there because the promise engine reads it, and this module decrements it
    // through that module's service (§21.4, §4.2).
    {
      resolve: "./src/modules/proofing",
    },
    // Discovery — E9. `search_query_log` (§28.4, "the cheapest merchandising
    // insight available") and `gift_finder_shortlist` (§13.2). Neither table is on
    // a customer's critical path, which is what lets the search route treat a
    // failed log write as a warning: §27.2's graceful-degradation rule applied to
    // our own analytics. The rules are in @tmm/search and @tmm/gift-finder, so the
    // Meilisearch path and the Postgres fallback cannot disagree about what a
    // query means.
    //
    // `search_query_log` carries a salted session hash and NEVER a customer id:
    // the search box on a personalisation store receives people's names (§30.3).
    {
      resolve: "./src/modules/discovery",
    },
    // Content, SEO and trust — E10. `content_document` (§9.2's policies and
    // §15.2's founder story, in our own database so a policy page renders when a
    // vendor is down and a change is reviewed), `redirect` (§9.3's slug
    // immutability, which apps/storefront/lib/url/routes.ts names as the missing
    // half of its own rule), and the review engine's `review` + `review_invite`.
    // The rules are in @tmm/seo — including gap G9's documented precedence — and
    // @tmm/reviews.
    {
      resolve: "./src/modules/content",
    },
    // Logistics — E11, the Shiprocket half. `shipment` holds what Medusa's
    // `fulfillment` has no concept of: the AWB, quoted-versus-billed freight, the
    // billable weight we computed, and whether the booking **compromised the
    // promised date** (§12.2) — which is the row §36.1's exception queue reads.
    // `shipment_tracking_event` keeps the whole courier feed, because it arrives
    // out of order and repeats itself (§27.2) and a correct answer needs the
    // history. Writes no lifecycle state: D4 keeps
    // /admin/orders/:id/transition the only writer, and this module names the
    // event the outbox then carries.
    {
      resolve: "./src/modules/logistics",
    },
  ]
})

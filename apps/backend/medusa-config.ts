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
  ]
})

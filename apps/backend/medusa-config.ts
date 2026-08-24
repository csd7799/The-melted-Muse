import { loadEnv, defineConfig } from '@medusajs/framework/utils'

loadEnv(process.env.NODE_ENV || 'development', process.cwd())

/* ========================================================================== *
 * INFRASTRUCTURE MODULES - B4 and B5 of docs/backend-to-production.md
 *
 * Medusa merges the `modules` array below with its own `sharedModules` list
 * rather than replacing it, so everything not named here still loads. What that
 * hides is which *implementation* loads: the defaults for cache, event bus,
 * workflow engine, locking and file are the in-memory and on-disk ones.
 *
 * There is a trap in the framework worth naming, because it produced a wrong
 * entry in the plan document. `define-config.js` DOES auto-wire the Redis
 * modules from `REDIS_URL` - but only on the Medusa Cloud path. Self-hosted
 * (which is us, on Render) takes `defaultModules` and stays in-memory no matter
 * what `REDIS_URL` says. Setting the variable and assuming it took effect is the
 * failure mode, and it is silent until a restart drops in-flight workflow state.
 *
 * So we wire them here, explicitly.
 * ========================================================================== */

const isProduction = process.env.NODE_ENV === 'production'

const redisUrl = process.env.REDIS_URL

/*
 * A deployed environment without Redis is refused rather than quietly degraded.
 *
 * This is the same refusal `loadConfig` already makes in @tmm/workers for
 * `QUEUE_DRIVER=memory` under NODE_ENV=production, and infra/render.yaml says of
 * it: "Both refusals are the design working: do not 'fix' either by setting the
 * driver to memory." The reasoning transfers exactly. In-memory locking is the
 * part that matters most - 21.4's atomic stock reservation and G7's gapless
 * invoice sequence are both correctness problems that a single-process lock
 * appears to solve right up until the second instance.
 *
 * render.yaml supplies REDIS_URL from the tmm-redis service, so this should
 * never fire in a correctly applied environment. It fires when somebody stands
 * one up by hand and forgets.
 */
if (isProduction && redisUrl === undefined) {
  throw new Error(
    'REDIS_URL is required when NODE_ENV=production. Medusa would otherwise run its ' +
      'in-memory cache, event bus, workflow engine and locking provider, which lose all ' +
      'state on restart and do not coordinate across instances. Stock reservation (21.4) ' +
      'and invoice numbering (G7) both depend on a real distributed lock. Set REDIS_URL - ' +
      'infra/render.yaml wires it from the tmm-redis service - rather than removing this check.',
  )
}

/*
 * Cloudflare R2, via the S3 provider. R2 is S3-compatible, so there is no
 * R2-specific package to install; the endpoint is what makes it R2.
 */
const r2 = {
  bucket: process.env.R2_BUCKET_UPLOADS,
  accountId: process.env.R2_ACCOUNT_ID,
  accessKeyId: process.env.R2_ACCESS_KEY_ID,
  secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
  publicUrl: process.env.R2_PUBLIC_URL,
}

const hasR2 =
  r2.bucket !== undefined &&
  r2.accountId !== undefined &&
  r2.accessKeyId !== undefined &&
  r2.secretAccessKey !== undefined

/*
 * Same refusal, and for a harder reason than Redis.
 *
 * The default file provider writes to the container's own disk, which on Render
 * is destroyed on every deploy. 14.4's uploads are customer artwork, and 30.3
 * notes they frequently show children - silently deleting those on a routine
 * deploy is worse than refusing to boot, and unlike Redis there is no symptom
 * until somebody goes looking for a file that is already gone.
 */
if (isProduction && !hasR2) {
  throw new Error(
    'R2_BUCKET_UPLOADS, R2_ACCOUNT_ID, R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY are all ' +
      'required when NODE_ENV=production. Without them Medusa falls back to the local file ' +
      'provider, which writes to the container disk - ephemeral on Render, so every deploy ' +
      'deletes customer uploads with no error and no trace. 30.3 also requires the bucket be ' +
      'region-pinned, which must be chosen when it is created and cannot be changed later.',
  )
}

/**
 * The Redis-backed modules, or nothing at all in local development.
 *
 * Returning `[]` rather than the in-memory packages is deliberate: Medusa's own
 * defaults already supply those, and naming them here would be a second place
 * the local default is decided.
 */
function infrastructureModules(): Record<string, unknown>[] {
  if (redisUrl === undefined) return []

  return [
    { resolve: '@medusajs/medusa/cache-redis', options: { redisUrl } },
    {
      resolve: '@medusajs/medusa/event-bus-redis',
      /*
       * Concurrency 1 to match what Medusa Cloud configures. The subscribers in
       * this project write to append-only tables (I10) and drive the order
       * lifecycle machine (D4); raising it is a decision about those, not a dial
       * to turn because events feel slow.
       */
      options: { redisUrl, workerOptions: { concurrency: 1 } },
    },
    { resolve: '@medusajs/medusa/workflow-engine-redis', options: { redis: { url: redisUrl } } },
    {
      resolve: '@medusajs/medusa/locking-redis',
      options: {
        providers: [
          {
            id: 'locking-redis',
            resolve: '@medusajs/medusa/locking-redis',
            is_default: true,
            options: { redisUrl },
          },
        ],
      },
    },
  ]
}

/**
 * R2 when it is configured, and Medusa's own default otherwise.
 *
 * `file_url` is the public read URL, which for R2 is either the bucket's r2.dev
 * address or a custom domain - it is NOT the S3 API endpoint, and conflating the
 * two produces upload URLs that work and download URLs that 403.
 */
function fileModule(): Record<string, unknown>[] {
  if (!hasR2) return []

  return [
    {
      resolve: '@medusajs/medusa/file',
      options: {
        providers: [
          {
            id: 's3',
            resolve: '@medusajs/medusa/file-s3',
            options: {
              file_url: r2.publicUrl,
              bucket: r2.bucket,
              endpoint: `https://${r2.accountId}.r2.cloudflarestorage.com`,
              access_key_id: r2.accessKeyId,
              secret_access_key: r2.secretAccessKey,
              /*
               * R2 ignores the region but the S3 client requires one, and
               * 'auto' is what Cloudflare's own documentation specifies.
               */
              region: 'auto',
            },
          },
        ],
      },
    },
  ]
}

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

    /*
     * Spread last so these win on a duplicate key - Medusa's transformModules
     * keeps the LAST entry for a given module, which is what lets these override
     * the in-memory defaults rather than collide with them.
     */
    ...infrastructureModules(),
    ...fileModule(),
  ]
})

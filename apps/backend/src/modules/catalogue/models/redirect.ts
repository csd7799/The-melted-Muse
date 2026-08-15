import { model } from '@medusajs/framework/utils'

/**
 * §9.3 — slug immutability, as a table.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * > "URLs are permanent contracts with Google. ... **Slug immutability: once
 * >  published, a slug never changes silently. Renaming creates a 301 redirect,
 * >  stored in the database and managed from the admin panel.**"
 *
 * The whole mechanism is those two sentences. What makes it a *table* rather
 * than a config file is the second half: the person who renames a product is the
 * owner, in the admin, at 11pm — not an engineer editing `next.config.ts` and
 * waiting for a deploy. A redirect that requires a deployment is a redirect that
 * does not get created, and the 404 it would have prevented is discovered weeks
 * later in Search Console.
 *
 * WHY IT LIVES IN THE CATALOGUE MODULE
 *
 * `TECHNICAL_ARCHITECTURE.md` §5.4 lists `redirect` under "commerce extensions"
 * alongside `collection_rule` and `waitlist_entry`. It belongs with the
 * catalogue because that is what generates its rows: a product renamed, a
 * category restructured, a collection retired (§11.2 — "keep the URL live
 * year-round"). Nothing outside the catalogue creates one.
 *
 * PATHS, NOT URLS
 *
 * `from_path` is a path with a leading slash and no origin, because the same row
 * must work on the production domain and on a preview deployment (§17.1, G12). A
 * stored `https://themeltedmuse.in/old` would send every preview visitor to
 * production.
 *
 * `to_path` is a path too. The first draft allowed an absolute URL for a move
 * off-site; `assertStorable` in `@tmm/seo` refuses one and `resolveRedirect`
 * would normalise it into nonsense, so the column now agrees with the code that
 * validates and reads it rather than permitting a third answer.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export const Redirect = model
  .define('redirect', {
    id: model.id().primaryKey(),

    /**
     * The path that was published and is now gone.
     *
     * Stored **normalised** — lower-case, leading slash, no trailing slash, no
     * query string — and the `CHECK` in the migration enforces it rather than
     * trusting the writer. `normalisePath` in `packages/seo/src/redirects.ts`
     * applies the same shape to an incoming *request* before matching, which is
     * what makes a link typed `/Products/Vanilla-Rose` find this row.
     */
    from_path: model.text(),

    /** Site-relative, leading slash. See the header note on why not an absolute URL. */
    to_path: model.text(),

    /**
     * 301 by default.
     *
     * §25.1 says "301 for permanent moves", and a rename is permanent by
     * definition — the old slug is never coming back, which is the entire point
     * of §9.3's immutability rule. 302 exists for the genuinely temporary case:
     * a seasonal collection pointed at a placeholder for eleven months of the
     * year (§11.2 — "keep the URL live year-round with next-season messaging").
     *
     * CHECK-constrained to those two in the migration. A 307 or a 308 here would
     * be a redirect whose method-preservation semantics nobody thought about on
     * a GET-only surface.
     */
    status_code: model.number().default(301),

    /**
     * Why the row exists, in the admin's words.
     *
     * Not decoration. A redirect table accumulates for years, and the question
     * asked of an old row is always "can this be deleted?" — which is
     * unanswerable without knowing what it was for. §27.2's audit log records
     * *who* and *when*; this records *why*.
     */
    note: model.text().nullable(),
  })
  .indexes([
    /*
     * The only read path, and it runs in middleware on requests that would
     * otherwise 404. Unique because two rows for one `from_path` is a coin flip
     * decided by row order — `assertStorable` in `@tmm/seo` refuses the second
     * one at write time, and this index is what makes that refusal a guarantee
     * rather than a check somebody can bypass with a direct insert.
     *
     * `where` keeps it soft-delete aware: a redirect removed and re-created must
     * not collide with its own tombstone.
     */
    { on: ['from_path'], unique: true, where: 'deleted_at IS NULL' },

    /*
     * "What points at this page?" — asked before deleting a page, and by the
     * admin's chain checker. §25.1 forbids redirect chains, and finding one
     * means looking up a row by its destination.
     */
    { on: ['to_path'], where: 'deleted_at IS NULL' },
  ])

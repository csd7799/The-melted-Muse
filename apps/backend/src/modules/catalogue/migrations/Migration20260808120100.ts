import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * §9.3's `redirect` table — slug immutability, roadmap **E3**.
 *
 * > "Once published, a slug never changes silently. Renaming creates a 301
 * >  redirect, stored in the database and managed from the admin panel."
 *
 * Three constraints carry the rules that a TypeScript union cannot, because the
 * paths that reach this table include a CSV import and a direct admin edit:
 *
 *   - `status_code` is 301 or 302 and nothing else. A 307 or 308 here would be a
 *     redirect whose method-preservation semantics nobody considered on a
 *     GET-only surface.
 *   - `from_path` is a normalised path: a leading slash, lower-case, no trailing
 *     slash, no query, no origin. A stored absolute URL would send every preview
 *     deployment's visitors to production (§17.1, G12).
 *   - `from_path <> to_path`. §25.1 forbids redirect chains; a row pointing at
 *     itself is the degenerate chain, and it renders as
 *     ERR_TOO_MANY_REDIRECTS on a URL that would have worked without the row.
 *     The storefront's resolver refuses it too — the constraint is the guarantee,
 *     the resolver is the safety net for rows written before it existed.
 *
 * A longer cycle (A→B→A) is deliberately **not** constrained here. Postgres
 * cannot express it without a trigger or a recursive check, and a trigger on a
 * table written by hand at 11pm is a failure mode of its own. The storefront's
 * loop detection handles it, and the admin's chain checker reports it.
 */
/*
 * RENAMED FROM `Migration20260808120000`, AND THE NAME IS LOAD-BEARING.
 *
 * Medusa tracks every module's migrations in ONE `mikro_orm_migrations` table,
 * keyed on the class name alone — there is no module column. Three modules had a
 * `Migration20260808120000`: compliance, proofing and this one. Modules migrate
 * in `medusa-config.ts` order, so compliance recorded the name, and this
 * migration and proofing's were then considered already-applied and skipped in
 * silence. `medusa db:migrate` reported success and `redirect` did not exist.
 *
 * Two timestamps collided that way and ten tables were missing: `redirect` here,
 * seven in proofing, two in logistics. Found on the first run against a real
 * Postgres — no amount of review finds it, because every file is correct on its
 * own and the failure is in the pair.
 *
 * A migration's class name is global to the application, not to its module.
 */
export class Migration20260808120100 extends Migration {

  override async up(): Promise<void> {

    this.addSql(`create table if not exists "redirect" ("id" text not null, "from_path" text not null, "to_path" text not null, "status_code" integer not null default 301, "note" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "redirect_pkey" primary key ("id"));`);

    // The only read path, and it runs in middleware on requests that would
    // otherwise 404. Unique, because two rows for one `from_path` is an
    // ambiguity nothing downstream can resolve correctly.
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_redirect_from_path" ON "redirect" ("from_path") WHERE deleted_at IS NULL;`);

    // "What points at this page?" — asked before deleting a page, and by the
    // chain checker §25.1's no-chains rule needs.
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_redirect_to_path" ON "redirect" ("to_path") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_redirect_deleted_at" ON "redirect" ("deleted_at") WHERE deleted_at IS NULL;`);

    // §25.1 — "301 for permanent moves". 302 is for §11.2's retired seasonal
    // collection, pointed at a placeholder for eleven months of the year.
    this.addSql(`ALTER TABLE "redirect" ADD CONSTRAINT "redirect_status_code" CHECK ("status_code" IN (301, 302));`);

    // A normalised path: leading slash, no trailing slash, no query, no origin,
    // lower-case. The root is permitted as a destination but not as a source —
    // a redirect *from* `/` is a site that cannot be reached.
    this.addSql(`ALTER TABLE "redirect" ADD CONSTRAINT "redirect_from_path_shape" CHECK ("from_path" ~ '^/[^?#[:space:]]*[^/?#[:space:]]$' AND "from_path" = lower("from_path"));`);

    /*
     * The destination is site-relative too, and this narrowed after E9.
     *
     * The first draft permitted `https?://` for "a page that has genuinely moved
     * off-site". `assertStorable` in `@tmm/seo` refuses exactly that — *"an
     * absolute URL here would send customers off-site from a form built to move
     * them within it"* — and `resolveRedirect` normalises a destination as a
     * path, which would mangle one. A column that accepts a value the validator
     * rejects and the resolver corrupts is a column with three opinions; the
     * constraint now agrees with the code that reads it.
     *
     * An off-site move is a real need and it is not this table's job. It is a
     * platform-level rule, and inventing a half-working version here would be the
     * kind of feature that is discovered by a customer landing on a mangled URL.
     */
    this.addSql(`ALTER TABLE "redirect" ADD CONSTRAINT "redirect_to_path_shape" CHECK ("to_path" ~ '^/[^?#[:space:]]*$');`);

    // The degenerate chain. See the header note.
    this.addSql(`ALTER TABLE "redirect" ADD CONSTRAINT "redirect_not_self" CHECK ("from_path" <> "to_path");`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "redirect" cascade;`);
  }
}

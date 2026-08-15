import { model } from '@medusajs/framework/utils'

/**
 * `content_document` — §3.4's CMS content, stored here rather than in a vendor.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT THIS TABLE IS *NOT* FOR: §9.2's FIVE LEGAL POLICIES
 *
 * Those are in-repo files, and the argument is in
 * `apps/storefront/lib/content/policies.ts`: the set is fixed, a test asserts
 * exactly which five exist, and the URLs are *quoted* — the footer links them,
 * Razorpay's onboarding asks for them, and a customer pastes them into a dispute.
 * A file per URL cannot be broken by a refactor of a shared route.
 *
 * `kind` still admits `policy` because the owner will eventually want a policy
 * they can edit without a deploy, and the day that is true this table is where it
 * goes. It is not where the launch-blocking five live.
 *
 * What this table *is* for is editorial content — the journal, occasion pages,
 * banners, the brand story — where the reasoning below applies and the
 * "reviewed change" property is worth less than being able to publish on a
 * Sunday.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY EDITORIAL CONTENT LIVES IN OUR OWN DATABASE RATHER THAN A VENDOR
 *
 * §9.2's policy pages and §15.2's trust set are **launch-blocking legal and trust
 * copy**: the cancellation policy has to state C7's rule, the proof policy has to
 * state C1's cut-off, and both are cited from the checkout the customer is
 * standing in. Three properties follow, and a hosted CMS gives none of them for
 * free:
 *
 *   - **The page renders when the vendor is down.** A policy page that 500s
 *     during a vendor outage is a checkout that cannot legally complete.
 *   - **Changes are reviewed.** A refund policy edited in a vendor UI is
 *     untested, unreviewed and unrevertable — §12's argument about email
 *     templates, applied to the copy with more consequence attached.
 *   - **`published_version` is a version, not a timestamp.** "What did the
 *     cancellation policy say on the day this order was placed" is a question
 *     somebody will ask, and `consent_record.policy_version` already promises an
 *     answer.
 *
 * The admin edits these; a `/hooks/cms` revalidation still exists (§6.4) for the
 * day an external CMS fronts the *editorial* content — the journal, occasion
 * pages — where none of the three properties above are worth the coupling.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export const ContentDocument = model.define('content_document', {
  id: model.id().primaryKey(),

  /** §9.3's slug rules apply: lowercase, hyphenated, no ids, no extensions. */
  slug: model.text(),

  /**
   * What kind of page this is. Drives the URL prefix, the sitemap segment it
   * appears in, and the robots directive `@tmm/seo`'s `robotsFor` assigns.
   */
  kind: model
    .enum(['policy', 'page', 'journal', 'occasion', 'faq', 'banner'])
    .default('page'),

  title: model.text(),

  /**
   * Markdown, rendered server-side and **never** injected as raw HTML (§16).
   *
   * The same rule as reviews, gift notes and personalisation text: the renderer
   * encodes, and a `<script>` in a policy page is text.
   */
  body: model.text(),

  /**
   * The G9 stack's `cms_override` layer — the top layer, and only when non-empty.
   *
   * Whitespace is not an override: `resolveMetadata` trims every layer before
   * accepting it, so a field somebody opened and closed cannot blank a page's
   * title. See `packages/seo/src/metadata.ts`.
   */
  seo_title: model.text().nullable(),
  seo_description: model.text().nullable(),

  /** A media key for the OG card, never a URL (`packages/seo/src/og.ts`). */
  og_image_key: model.text().nullable(),

  /**
   * Bumped on every publish. Cited by `consent_record.policy_version`, so it is
   * the answer to "what did they actually agree to".
   */
  published_version: model.number().default(0),

  /** Null while in draft. A draft policy page is a 404, exactly like a draft product. */
  published_at: model.dateTime().nullable(),

  /** Sort order within a kind — the footer's policy list, the banner rotation. */
  position: model.number().default(0),
})

export default ContentDocument

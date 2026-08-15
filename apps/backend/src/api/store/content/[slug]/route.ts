import type { MedusaRequest, MedusaResponse } from '@medusajs/framework/http'
import { deriveDescription, resolveMetadata, robotsFor, type PageKind } from '@tmm/seo'

import { CONTENT_MODULE } from '../../../../modules/content'
import type ContentModuleService from '../../../../modules/content/service'

/**
 * `GET /store/content/:slug` — a published policy, page or journal entry (§9.2,
 * §15.2).
 *
 * **A draft is a 404, not a 403** — the same rule the PDP follows. An unpublished
 * page must be indistinguishable from a non-existent one, or the endpoint
 * enumerates unreleased content by returning a different status for it.
 *
 * The response carries the **resolved** metadata rather than the raw fields, so
 * the storefront cannot accidentally implement G9's precedence a second, different
 * way. `title_source` comes back with it: the admin prints "this title comes from
 * the CMS override" beside the input, which is the thing that makes G9's stack
 * safe to give to two editors.
 */

const BRAND = 'The Melted Muse'

const KIND_TO_PAGE_KIND: Readonly<Record<string, PageKind>> = Object.freeze({
  policy: 'policy',
  page: 'static',
  journal: 'journal',
  occasion: 'occasion',
  faq: 'static',
  banner: 'static',
})

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const slug = String(req.params['slug'] ?? '')
  const kind = typeof req.query['kind'] === 'string' ? req.query['kind'] : 'policy'

  const content = req.scope.resolve<ContentModuleService>(CONTENT_MODULE)

  const [document] = (await content.listContentDocuments({ slug, kind })) as {
    id: string
    slug: string
    kind: string
    title: string
    body: string
    seo_title: string | null
    seo_description: string | null
    og_image_key: string | null
    published_version: number
    published_at: Date | null
  }[]

  if (document === undefined || document.published_at === null) {
    res.status(404).json({
      code: 'content_not_found',
      message: `No published ${kind} at \`${slug}\`.`,
    })
    return
  }

  const metadata = resolveMetadata({
    title: {
      cms_override: document.seo_title,
      derived: `${document.title} | ${BRAND}`,
      template_default: BRAND,
    },
    description: {
      cms_override: document.seo_description,
      // Lazy: on a long journal entry this walks the body to a sentence boundary,
      // and an override that wins means it is never walked at all.
      derived: () => deriveDescription(document.body),
      template_default:
        'Hand-poured candles, custom teddy bears and personalised gifts, made to order in India.',
    },
  })

  res.json({
    slug: document.slug,
    kind: document.kind,
    title: document.title,
    body: document.body,
    /**
     * The version the customer is reading. `consent_record.policy_version` cites
     * this, which is what makes "what did they agree to" answerable rather than
     * approximate.
     */
    published_version: document.published_version,
    published_at: document.published_at,
    og_image_key: document.og_image_key,
    seo: {
      title: metadata.title,
      title_source: metadata.title_source,
      description: metadata.description,
      description_source: metadata.description_source,
      robots: robotsFor(KIND_TO_PAGE_KIND[document.kind] ?? 'static'),
    },
  })
}

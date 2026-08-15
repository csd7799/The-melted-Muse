import { MedusaService } from '@medusajs/framework/utils'

import { ContentDocument } from './models/content-document'
import { Review } from './models/review'
import { ReviewInvite } from './models/review-invite'

/**
 * The content module's service — roadmap **E10**.
 *
 * Holds no rules: `@tmm/seo` decides metadata precedence and redirect validity,
 * `@tmm/reviews` decides eligibility, screening and aggregation. This reads and
 * writes rows.
 */
class ContentModuleService extends MedusaService({
  ContentDocument,
  Review,
  ReviewInvite,
}) {
  /**
   * Published documents of one kind, in display order.
   *
   * `published_at` is checked here rather than by the caller for the same reason
   * the PDP 404s a draft: an unpublished policy page must be indistinguishable
   * from a non-existent one, or the endpoint enumerates unreleased content.
   */
  async publishedByKind(kind: string): Promise<Record<string, unknown>[]> {
    return this.listContentDocuments(
      { kind, published_at: { $ne: null } },
      { order: { position: 'ASC', title: 'ASC' } },
    ) as Promise<Record<string, unknown>[]>
  }
}

export default ContentModuleService

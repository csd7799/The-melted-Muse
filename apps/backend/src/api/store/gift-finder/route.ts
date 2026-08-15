import type { MedusaRequest, MedusaResponse } from '@medusajs/framework/http'
import { ContainerRegistrationKeys } from '@medusajs/framework/utils'
import {
  GiftFinderInputError,
  STEP_DEFINITIONS,
  assertValidAnswers,
  buildShortlist,
  canBuildShortlist,
  nextStep,
  progress,
  type Answers,
} from '@tmm/gift-finder'

import { DISCOVERY_MODULE } from '../../../modules/discovery'
import type DiscoveryModuleService from '../../../modules/discovery/service'
import { giftFinderCandidates, type PgConnection } from '../../../lib/gift-finder-candidates'

/**
 * `GET /store/gift-finder` — the questions.
 * `POST /store/gift-finder` — the answers in, a scored shortlist out (§13.2).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THE QUESTIONS COME FROM THE SERVER
 *
 * They are §21.2 tag values, and a hard-coded copy in the storefront is a copy
 * that drifts from the vocabulary the products are actually tagged with — which
 * shows up as a question whose answer returns nothing. `@tmm/gift-finder`'s parity
 * test keeps the option lists inside the tag vocabulary; serving them from here is
 * what makes the storefront inherit that guarantee instead of re-stating it.
 *
 * The POST is idempotent and carries no side effect a customer depends on: the
 * shortlist is derived from the answers, so the same body always produces the same
 * response. The `gift_finder_shortlist` write is analytics — see the note beside
 * this route's rate-limit rule.
 * ─────────────────────────────────────────────────────────────────────────────
 */

export async function GET(_req: MedusaRequest, res: MedusaResponse): Promise<void> {
  res.json({
    steps: STEP_DEFINITIONS.map((definition) => ({
      step: definition.step,
      question: definition.question,
      skippable: definition.skippable,
      options: definition.options,
    })),
  })
}

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const body = (req.body ?? {}) as { answers?: Record<string, string> }
  const submitted = body.answers ?? {}

  let answers: Answers
  try {
    assertValidAnswers(submitted)
    answers = submitted as Answers
  } catch (error) {
    if (error instanceof GiftFinderInputError) {
      res.status(400).json({ code: 'invalid_gift_finder_answers', message: error.message })
      return
    }
    throw error
  }

  // A partial brief is not an error — it is the customer being two questions in.
  // Answering with the next question rather than a 400 is what lets the storefront
  // drive the whole flow from one endpoint.
  if (!canBuildShortlist(answers)) {
    res.json({
      complete: false,
      next_step: nextStep(answers),
      progress: progress(answers),
      shortlist: null,
    })
    return
  }

  const pg = req.scope.resolve<PgConnection>(ContainerRegistrationKeys.PG_CONNECTION)
  const discovery = req.scope.resolve<DiscoveryModuleService>(DISCOVERY_MODULE)

  const candidates = await giftFinderCandidates(pg, answers)
  const shortlist = buildShortlist(candidates, answers)

  void discovery
    .recordShortlist({
      code: shortlist.code,
      answers: answers as Record<string, string>,
      product_ids: shortlist.entries.map((entry) => entry.product_id),
      relaxations: shortlist.relaxations.map((relaxation) => ({
        dropped: relaxation.dropped,
        explanation: relaxation.explanation,
      })),
      occurred_at: new Date(),
    })
    .catch((error: unknown) => {
      console.error(
        `[gift-finder] shortlist analytics write failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      )
    })

  res.json({
    complete: true,
    next_step: nextStep(answers),
    progress: progress(answers),
    shortlist: {
      code: shortlist.code,
      entries: shortlist.entries,
      // Never widened silently: the page prints these above the results.
      relaxations: shortlist.relaxations,
    },
  })
}

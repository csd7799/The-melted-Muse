import type { MedusaRequest, MedusaResponse } from '@medusajs/framework/http'
import { MedusaError } from '@medusajs/framework/utils'
import {
  TOKEN_PURPOSES,
  hasBlockingFlag,
  nonResponsePolicyText,
  buildChaseSchedule,
  roundLabel,
  type DesignSnapshot,
  type ProofFlag,
} from '@tmm/proofing'

import { PROOFING_MODULE } from '../../../../modules/proofing'
import type ProofingModuleService from '../../../../modules/proofing/service'

/**
 * `GET /store/proofs/:token` — roadmap **E5.6**.
 *
 * The page a customer lands on from the proof email. **No session, no account,
 * no login.**
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS ENDPOINT IS UNAUTHENTICATED, DELIBERATELY
 *
 * §14.2 lets a guest design and buy without an account. C1 cancels and refunds
 * the order if the proof goes unanswered by the cut-off. A login wall between the
 * customer and the approve button is therefore not friction — it is a refund, and
 * a password reset at 11pm before Diwali is how an order everybody wanted
 * fulfilled ends up cancelled.
 *
 * **D6** puts the proof link outside authentication entirely and the token carries
 * the authorisation instead. Every property that makes that safe is a column on
 * `proof_token` and a branch in `verifyProofToken`, not a convention here.
 *
 * WHAT THIS RESPONSE DELIBERATELY DOES NOT CONTAIN
 *
 * No print master key, no original upload key, no order total, no customer
 * record, no staff notes. §19's data minimisation, applied to a URL that gets
 * forwarded: customers forward these to the person the gift is for and to
 * WhatsApp groups, and everything in this body should be safe in a stranger's
 * hands. What it contains is the rendered proof, what the customer typed, and the
 * policy that governs their deadline.
 *
 * The proof *image* is fetched with a separate `proof_view` token for the same
 * reason — Gmail fetches and caches every image URL, so that one must not carry
 * the right to decide anything.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see packages/proofing/src/tokens.ts, §14.5, §43.4, DECISIONS.md C1, D6, D15
 */

/** HTTP status for a token refusal. Nothing here is a 401: there is no realm to authenticate against. */
function statusForRefusal(code: string): number {
  switch (code) {
    // Indistinguishable from "no such token", on purpose. A 404 also stops the
    // response body being a proof-id oracle.
    case 'token_invalid':
      return 404
    case 'token_expired':
    case 'token_consumed':
      return 410
    case 'token_wrong_purpose':
      return 403
    // The token is ours and the proof has moved on. 409, and the message explains
    // — a 404 here is indistinguishable from a broken link and generates a support
    // ticket instead of a reply.
    case 'proof_not_actionable':
      return 409
    default:
      return 400
  }
}

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const token = req.params['token']
  const proofId = typeof req.query['p'] === 'string' ? req.query['p'] : undefined

  if (token === undefined || token.length === 0) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, 'A proof token is required.')
  }

  /* The proof id travels in the query string alongside the token.
   *
   * It has to, and the reason is worth stating: the stored digest is taken over
   * material that *binds* the proof id (`tokenMaterial`), which is what stops a
   * digest lifted from one row working against another. Verifying therefore needs
   * both halves. The id is not a secret and not a credential — presenting it with
   * the wrong token yields exactly `token_invalid`, the same as presenting it with
   * nothing.                                                                    */
  if (proofId === undefined || proofId.length === 0) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      'This link is incomplete — it is missing its `p` parameter. Use the link exactly as it was ' +
        'sent rather than retyping it.',
    )
  }

  const proofing: ProofingModuleService = req.scope.resolve(PROOFING_MODULE)

  const { verification, proofId: resolvedId } = await proofing.verifyToken({
    proofId,
    presented: token,
    expectedPurpose: TOKEN_PURPOSES.PROOF_DECISION,
    now: new Date(),
  })

  if (!verification.ok) {
    res.status(statusForRefusal(verification.code)).json({
      code: verification.code,
      message: verification.message,
      request_id: req.requestId,
    })
    return
  }

  // `verification.ok` implies a matched row, so this is narrowing rather than a
  // real branch — but `noUncheckedIndexedAccess` and honesty both prefer it to a
  // non-null assertion.
  if (resolvedId === null) {
    throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, 'A verified token resolved no proof.')
  }

  const [proof] = await proofing.listProofs({ id: resolvedId })

  if (proof === undefined) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Proof \`${resolvedId}\` no longer exists.`)
  }

  const snapshot = proof.design_snapshot as unknown as DesignSnapshot
  const flags = (proof.flags ?? []) as unknown as readonly ProofFlag[]

  /* The policy statement, generated from the numbers the scheduler actually runs
   * on rather than written as static copy.
   *
   * C1 requires this to be "published on the site as policy and stated on the
   * proof itself". Static copy would drift from the behaviour, and a policy
   * statement that drifts is worse than none: it is a promise the system does not
   * keep, in writing, shown to the person it was made to.                        */
  const schedule = buildChaseSchedule({
    sentAt: (proof.sent_at ?? new Date()).toISOString(),
    ...(readCutOffHours() === undefined ? {} : { cutOffHours: readCutOffHours() as number }),
  })

  res.status(200).json({
    proof_id: proof.id,
    round: proof.round,
    round_label: roundLabel(proof.round),
    /** Null while the render is still queued. The page shows "preparing your proof". */
    render_key: proof.render_key,
    sent_at: proof.sent_at,

    /**
     * What the customer typed, area by area — the thing they are actually being
     * asked to check. Read from the **snapshot**, never from the live design: the
     * snapshot is what this proof depicts, and §28.2's whole argument is that the
     * two can differ.
     */
    values: snapshot.values,
    areas: snapshot.areas.map((area) => ({ id: area.id, name: area.name, type: area.type })),

    /**
     * Advisory flags only, and only the customer-facing ones.
     *
     * A blocking flag means the proof should never have been sent — `planBatch`
     * holds those and the review screen surfaces them. If one is somehow present
     * here it is our failure, not something to explain to the customer, so the
     * body says the proof is being checked rather than listing an unscanned image.
     */
    under_review: hasBlockingFlag(flags),
    advisories: hasBlockingFlag(flags)
      ? []
      : flags.map((flag) => ({ code: flag.code, message: flag.message })),

    /** C1, stated on the proof itself, in the numbers that govern this proof. */
    response_policy: nonResponsePolicyText(schedule),
    respond_by: schedule.cutOffAt,

    /**
     * §30.4, and §43.3's requirement that this be stated "at checkout and on the
     * proof, not discovered afterwards". The customer is approving something that
     * cannot then be cancelled, and this is the moment they are told so.
     */
    cancellation_notice:
      'Once you approve, production begins and this item can no longer be cancelled — ' +
      'personalised goods cannot be resold. Please check the spelling carefully.',
  })
}

/** `PROOF_CUT_OFF_HOURS`, or undefined to let the package's default stand. See OQ3. */
function readCutOffHours(): number | undefined {
  const raw = process.env['PROOF_CUT_OFF_HOURS']
  if (raw === undefined || raw.trim() === '') return undefined
  const parsed = Number(raw)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined
}

import { Module } from '@medusajs/framework/utils'

import ProofingModuleService from './service'

/**
 * The proofing module — roadmap epic **E5**, §5.3.
 *
 * The persistence for the pipeline between "the customer paid" and "we made the
 * thing". §43.3 puts one rule over all of it — *for an order containing a
 * personalised line, the only path into `in_production` is through
 * `proof_approved`* — and calls the guard that enforces it "the single most
 * valuable line of code in the system". That guard is in
 * `@tmm/order-lifecycle`. These are the tables it guards.
 *
 * | Table | § | Purpose |
 * |---|---|---|
 * | `proof` | §5.3, E5.1 | The frozen `design_snapshot`, and this artwork's own status |
 * | `proof_token` | §5.3, E5.6 | Signed, expiring, single-purpose approval links |
 * | `production_artefact` | §5.3, E5.3 | D3's typed, versioned output file |
 * | `digitising_task` | §5.3, E5.3 | The manual embroidery step §14.3 assumed away |
 * | `artefact_download` | §5.3, E5.9 | §27.3's mandatory print-file access log |
 * | `qc_record` | §5.3, §36.3 | The checklist as data, so §34's remake rate has a cause |
 * | `proof_escalation` | — | §37.3's "escalates to a call", which §5.3 has no row for |
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE ONE §5.3 TABLE THAT IS NOT HERE
 *
 * `production_capacity` lives in the **delivery** module. That is not an accident
 * of ordering, and that module's own comment explains it at length: the roadmap
 * files capacity as E5.10 and the dependency graph reads `E5.10 capacity ──► E6
 * delivery promise`, but E6 shipped first and a table owned only by its future
 * writer is a table the promise cannot read. Capacity exists to be *promised
 * against*, so the reader owns the rows.
 *
 * E5.10's remaining half — decrementing them on the transition to `in_production`
 * (§21.4) — is `DeliveryModuleService.consumeCapacity`, called across the module
 * boundary as a service call rather than reached as a foreign key (§4.2). A
 * `CHECK` on that table makes over-booking impossible regardless of which module
 * gets the arithmetic wrong.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * **This module holds no proofing rules.** They are in `@tmm/proofing` — pure,
 * zero-dependency, and covered including a parity suite that fails the build when
 * its borrowed constants drift from the lifecycle machine or the constraint
 * engine. What a snapshot contains, what gets flagged, which artefact a template
 * yields, how many rounds a customer gets, when a chase is due and whether a
 * download is permitted are all decided there.
 *
 * The two things the service adds are the two a pure package cannot have: the
 * **HMAC** behind the approval token, and **serialisation** — turning a unique-index
 * collision on `(line, version)` into a refusal a caller can act on.
 *
 * This file is the module's ONLY public surface (§4.2). Nothing outside this
 * folder imports a model or a repository directly.
 */
export const PROOFING_MODULE = 'proofing'

export default Module(PROOFING_MODULE, {
  service: ProofingModuleService,
})

export { ArtefactDownload } from './models/artefact-download'
export { DigitisingTask } from './models/digitising-task'
export { Proof } from './models/proof'
export { ProofEscalation } from './models/proof-escalation'
export { ProofToken } from './models/proof-token'
export { ProductionArtefact } from './models/production-artefact'
export { QcRecord } from './models/qc-record'

export type { MintedToken, NewProofInput } from './service'

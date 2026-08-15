/**
 * E5.9 — print-file download.
 *
 * The structural property being tested is that permission and the audit record
 * arrive together. There is no shape of `decideArtefactDownload`'s result that
 * grants access without also handing back the row §27.3 requires — so "allowed
 * but unlogged" cannot be written by accident.
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  DOWNLOAD_PURPOSES,
  DOWNLOAD_REFUSAL_CODES,
  DOWNLOAD_URL_TTL_SECONDS,
  decideArtefactDownload,
  type DownloadableArtefact,
} from './download.ts'
import { ProofingDataError } from './types.ts'

const NOW = '2026-11-02T12:00:00.000Z'

const v1: DownloadableArtefact = {
  id: 'art_1',
  type: 'print_raster',
  version: 1,
  storageKey: 'artefacts/art_1.tif',
  accepted: true,
}

const v2: DownloadableArtefact = {
  id: 'art_2',
  type: 'print_raster',
  version: 2,
  storageKey: 'artefacts/art_2.tif',
  accepted: true,
}

function decide(overrides: Partial<Parameters<typeof decideArtefactDownload>[0]> = {}) {
  return decideArtefactDownload({
    artefacts: [v1, v2],
    actorId: 'usr_ravi',
    actorRole: 'production',
    at: NOW,
    ip: '203.0.113.7',
    purpose: DOWNLOAD_PURPOSES.PRODUCTION,
    orderClosed: false,
    ...overrides,
  })
}

describe('permission and the record arrive together', () => {
  it('returns the row that must be written alongside the key', () => {
    const decision = decide()

    assert.equal(decision.allowed, true)
    if (!decision.allowed) return

    assert.equal(decision.storageKey, v2.storageKey)
    assert.equal(decision.urlTtlSeconds, DOWNLOAD_URL_TTL_SECONDS)
    assert.deepEqual(decision.record, {
      artefactId: 'art_2',
      actorId: 'usr_ravi',
      actorRole: 'production',
      downloadedAt: NOW,
      ip: '203.0.113.7',
      purpose: DOWNLOAD_PURPOSES.PRODUCTION,
      artefactVersion: 2,
    })
  })

  it('records a missing IP as null rather than as a placeholder', () => {
    const decision = decide({ ip: null })
    assert.equal(decision.allowed ? decision.record.ip : 'unset', null)
  })

  it('refuses to decide at all without an identified actor', () => {
    // §27.3 asks who took a copy, and "unknown" is not an answer that can be
    // given three weeks later.
    assert.throws(() => decide({ actorId: '  ' }), ProofingDataError)
  })
})

describe('version handling', () => {
  it('serves the latest version by default', () => {
    assert.equal(decide().allowed ? (decide() as { storageKey: string }).storageKey : null, v2.storageKey)
  })

  it('refuses a superseded version unless the caller says it means it', () => {
    // The common cause is a stale link, and serving version 1 to somebody about
    // to load a machine is how a correction gets ignored.
    const decision = decide({ versionRequested: 1 })

    assert.equal(decision.allowed === false ? decision.code : null, DOWNLOAD_REFUSAL_CODES.SUPERSEDED)
  })

  it('serves a superseded version to an investigator who asked for it', () => {
    const decision = decide({
      versionRequested: 1,
      historical: true,
      purpose: DOWNLOAD_PURPOSES.INVESTIGATION,
    })

    assert.equal(decision.allowed, true)
    assert.equal(decision.allowed ? decision.record.artefactVersion : null, 1)
  })

  it('refuses a version that does not exist', () => {
    const decision = decide({ versionRequested: 9, historical: true })

    assert.equal(decision.allowed === false ? decision.code : null, DOWNLOAD_REFUSAL_CODES.NOT_FOUND)
  })

  it('serves the latest explicitly-requested version without the historical flag', () => {
    assert.equal(decide({ versionRequested: 2 }).allowed, true)
  })
})

describe('refusals', () => {
  it('explains an absent artefact in terms a person can act on', () => {
    const decision = decide({ artefacts: [] })

    assert.equal(decision.allowed === false ? decision.code : null, DOWNLOAD_REFUSAL_CODES.NOT_FOUND)
    // For an embroidery line this is the normal state, and the message says so.
    assert.match(decision.allowed === false ? decision.message : '', /digitised by a person/)
  })

  it('refuses once the order is cancelled or refunded', () => {
    const decision = decide({ orderClosed: true })

    assert.equal(
      decision.allowed === false ? decision.code : null,
      DOWNLOAD_REFUSAL_CODES.ORDER_CLOSED,
    )
  })

  it('refuses a digitised file nobody has checked against the proof', () => {
    const decision = decide({
      artefacts: [
        { id: 'art_9', type: 'embroidery_stitch', version: 1, storageKey: 'k', accepted: false },
      ],
    })

    assert.equal(
      decision.allowed === false ? decision.code : null,
      DOWNLOAD_REFUSAL_CODES.NOT_ACCEPTED,
    )
  })

  it('puts the closed order before the version question', () => {
    // The artwork stops being ours to hand out at all, so the version somebody
    // asked for is beside the point.
    const decision = decide({ orderClosed: true, versionRequested: 1 })

    assert.equal(
      decision.allowed === false ? decision.code : null,
      DOWNLOAD_REFUSAL_CODES.ORDER_CLOSED,
    )
  })
})

describe('purposes', () => {
  it('records the purpose, so a remake download is countable', () => {
    // Free text cannot be counted, and §34's remake rate wants a cause attached.
    const decision = decide({ purpose: DOWNLOAD_PURPOSES.REMAKE })

    assert.equal(decision.allowed ? decision.record.purpose : null, DOWNLOAD_PURPOSES.REMAKE)
  })

  it('keeps the URL short-lived', () => {
    // Five minutes: long enough to click through, dead before the URL in a
    // browser history or a proxy log is interesting.
    assert.equal(DOWNLOAD_URL_TTL_SECONDS, 300)
  })
})

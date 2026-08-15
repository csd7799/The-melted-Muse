/**
 * Shared fixtures for the E5 test suite.
 *
 * A `.test-support.ts` suffix rather than a `__fixtures__` directory: the
 * package's `test` script globs `src/*.test.ts`, so this file is not itself
 * collected as a suite, and `tsconfig.build.json` excludes `*.test.ts` — which
 * this is not, so it would otherwise be emitted into `dist`. The `exclude` in
 * that file is widened to match this suffix for exactly that reason.
 *
 * Everything here is deliberately *valid*. Each test mutates one field away from
 * valid, which is what makes a failure readable: the diff between the fixture
 * and the test is the thing under test.
 */

import type { AssetSnapshot, FontSnapshot, SnapshotInput } from './snapshot.ts'
import type { Design, PersonalisationTemplate } from './types.ts'

export const NOW = '2026-11-02T09:00:00.000Z'

export const template: PersonalisationTemplate = {
  id: 'tpl_mug',
  productId: 'prod_mug',
  artefactType: 'print_raster',
  status: 'published',
  requiredDpi: 300,
  areas: [
    {
      id: 'area_name',
      name: 'Name',
      type: 'text',
      priceDeltaMinor: 15000,
      maxCharacters: 20,
      allowedCharset: 'latin_basic',
      allowedFonts: ['Cormorant', 'Inter'],
      allowedColours: ['espresso', 'amber'],
    },
    {
      id: 'area_photo',
      name: 'Photograph',
      type: 'image',
      priceDeltaMinor: 25000,
      minResolutionPx: { width: 1200, height: 900 },
    },
  ],
}

export const design: Design = {
  id: 'des_1',
  templateId: 'tpl_mug',
  values: {
    area_name: { type: 'text', text: 'Aisha', font: 'Cormorant', colour: 'espresso' },
    area_photo: {
      type: 'image',
      assetId: 'ast_1',
      widthPx: 2400,
      heightPx: 1800,
      byteSize: 1_200_000,
      scanStatus: 'clean',
      moderationStatus: 'passed',
    },
  },
}

export const asset: AssetSnapshot = {
  assetId: 'ast_1',
  originalKey: 'uploads/ast_1/original.jpg',
  printMasterKey: 'masters/ast_1/print.tif',
  widthPx: 2400,
  heightPx: 1800,
  dpiAtPrintSize: 600,
}

export const font: FontSnapshot = {
  family: 'Cormorant',
  weight: '400',
  fileKey: 'fonts/cormorant-400.otf',
  licenceType: 'commercial-desktop',
  permitsEmbedding: true,
  permitsEmbroidery: false,
  licenceExpiresAt: null,
}

export const printSpec = {
  printWidthMm: 200,
  printHeightMm: 90,
  colourProfile: 'FOGRA39',
  bleedMm: 3,
  safeMarginMm: 5,
}

export function snapshotInput(overrides: Partial<SnapshotInput> = {}): SnapshotInput {
  return {
    takenAt: NOW,
    design,
    template,
    printSpec,
    assets: [asset],
    fonts: [font],
    ...overrides,
  }
}

/** Brand colours resolved to hex, as the caller of `flagProof` supplies them. */
export const COLOUR_HEX: Record<string, string> = {
  espresso: '#2B1B12',
  amber: '#D08A2C',
  cream: '#FAF5EC',
}

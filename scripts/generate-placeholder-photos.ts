/**
 * Fill every empty photo slot with something that is obviously not a photograph.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS EXISTS
 *
 * `docs/pr-product-photos.md` documents a preview mode — `TMM_PDP_FIXTURE=1`,
 * no Postgres, no Medusa — for design review of the PDP. It does not work.
 * The fixture cites fifty-five images under `apps/storefront/public/products/`
 * and not one of them is in the repository, so every gallery, every thumbnail
 * strip and every product-card crop renders as a broken image. The reviewer
 * checklist in that same document asks for "no broken links or 404s for
 * images", which nobody could ever have ticked.
 *
 * The images themselves belong to the content team and are shot, not written.
 * What can be written is the slot: a correctly-sized, brand-toned panel that
 * holds the layout honestly so spacing, aspect ratio and CLS can be reviewed
 * before the photographs arrive.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT KEEPS THIS FROM BECOMING A LIE
 *
 * A placeholder that looks like a photograph is worse than a broken image,
 * because a broken image cannot be mistaken for finished work. So:
 *
 *   - Every tile carries the word PLACEHOLDER, the slug it belongs to and the
 *     shot it is standing in for. A reviewer looking at a page can name the
 *     missing photograph without opening the manifest.
 *   - **An existing file is never overwritten.** Drop a real `lifestyle.jpg`
 *     into the directory and the next run leaves it alone and says so. That is
 *     the whole migration path: replace files one at a time, in any order, and
 *     the generator quietly stops caring about the ones that are done.
 *   - The manifest is the source of truth for what to draw, not this file, so a
 *     product added to `docs/image-upload-manifest.csv` needs no code change.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * ON `sharp`
 *
 * Not declared in any `package.json`, deliberately — it arrives with `next`, so
 * anyone who can build the storefront already has it. This is a manual tool run
 * by a human when the manifest changes; nothing in CI, in a test, or at runtime
 * imports it. Declaring a dependency to serve one offline script would put it in
 * the storefront's install graph forever, which DECISIONS.md asks us not to do
 * casually. If `next` ever stops shipping it, this script fails loudly on the
 * import and the manifest is still readable by hand.
 *
 * Run:
 *   node --experimental-strip-types scripts/generate-placeholder-photos.ts
 *   node --experimental-strip-types scripts/generate-placeholder-photos.ts --check
 *
 * `--check` writes nothing, needs no `sharp`, and exits non-zero if a slot is
 * empty *or* still holds a stand-in. That is the pre-promotion question — "is
 * production about to serve a tile that says PLACEHOLDER on it" — and it is
 * answerable only because every generated file signs itself; see
 * `signAsPlaceholder` for why the signature is in the bytes.
 */

import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { createRequire } from 'node:module'

import { brandColour, borderColour, textColour } from '@tmm/design-tokens/tokens'

const REPO_ROOT = resolve(import.meta.dirname, '..')
const MANIFEST = join(REPO_ROOT, 'docs', 'image-upload-manifest.csv')
const PUBLIC_PRODUCTS = join(REPO_ROOT, 'apps', 'storefront', 'public', 'products')

/** One row of `docs/image-upload-manifest.csv`. */
type ManifestRow = {
  readonly slug: string
  readonly shotKind: string
  readonly filename: string
  readonly altText: string
  readonly width: number
  readonly height: number
}

/**
 * A CSV reader, because the alt text is prose.
 *
 * "The candle held in an open hand, showing it is a little larger than a
 * teacup." — that comma is inside a quoted field, so `line.split(',')` gets the
 * width and height wrong and draws a tile of the wrong shape. Sixteen lines of
 * state machine is cheaper than a parser dependency and cheaper still than
 * discovering the bug as a layout that only looks slightly off.
 */
function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false

  for (let i = 0; i < text.length; i++) {
    const char = text[i]

    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i++
        } else quoted = false
      } else field += char
      continue
    }

    if (char === '"') quoted = true
    else if (char === ',') {
      row.push(field)
      field = ''
    } else if (char === '\n') {
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else if (char !== '\r') field += char
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field)
    rows.push(row)
  }
  return rows.filter((r) => r.some((cell) => cell.trim().length > 0))
}

function readManifest(path: string = MANIFEST): readonly ManifestRow[] {
  const [header, ...body] = parseCsv(readFileSync(path, 'utf8'))
  if (header === undefined) throw new Error(`${path} is empty`)

  const index = (name: string): number => {
    const at = header.indexOf(name)
    if (at === -1) throw new Error(`${path} has no \`${name}\` column`)
    return at
  }

  const [slugAt, kindAt, fileAt, altAt, wAt, hAt] = [
    index('slug'),
    index('shot_kind'),
    index('filename'),
    index('alt_text'),
    index('width'),
    index('height'),
  ]

  return body.map((cells, n) => {
    const at = (column: number): string => {
      const value = cells[column]
      if (value === undefined) throw new Error(`${path} row ${n + 2} is short`)
      return value.trim()
    }
    return {
      slug: at(slugAt),
      shotKind: at(kindAt),
      filename: at(fileAt),
      altText: at(altAt),
      width: Number(at(wAt)),
      height: Number(at(hAt)),
    }
  })
}

/**
 * A tone per shot, so six placeholders are six things rather than one thing.
 *
 * At thumbnail size the text is unreadable, and a gallery strip of six identical
 * panels tells a reviewer nothing about whether the ordering rule in
 * `zones/gallery.tsx` is working. Distinct fills make lifestyle-first visible at
 * a glance — which is the one property of the strip worth checking by eye.
 *
 * Every value is a design token. Authoring a hex here would put a colour outside
 * the system into a file a reviewer looks at while judging colour.
 */
const SHOT_TONE: Readonly<Record<string, string>> = {
  hero_lifestyle: brandColour.amber,
  clean_product: brandColour.cream,
  texture_closeup: brandColour.espresso,
  scale_reference: brandColour.amberDeep,
  packaging_gift: brandColour.rose,
  brand_edit: borderColour.subtle,
}

/**
 * Slots the manifest will never list, because no photographer will shoot them.
 *
 * `review-3.jpg` is a *customer's* photograph attached to a review — the fixture
 * carries one because a review with a photo and a review without one lay out
 * differently, and §12.1's Reviews zone has to handle both. It is not a product
 * shot, so putting it in the content team's upload manifest would be asking them
 * for something they cannot supply. It still has to exist, or the zone renders a
 * broken image in the one preview mode we have.
 */
const FIXTURE_EXTRAS: readonly ManifestRow[] = [
  {
    slug: 'amber-oud-soy-candle',
    shotKind: 'customer_review',
    filename: 'review-3.jpg',
    altText: 'A customer photograph of the candle burning on a wooden shelf.',
    width: 800,
    height: 800,
  },
]

const SHOT_LABEL: Readonly<Record<string, string>> = {
  hero_lifestyle: 'Hero / lifestyle',
  clean_product: 'Clean product',
  texture_closeup: 'Texture close-up',
  scale_reference: 'Scale reference',
  packaging_gift: 'Packaging / gift',
  brand_edit: 'Brand / editorial',
  customer_review: 'Customer review photo',
}

/** XML-escape, so an ampersand in a product name cannot break the document. */
function escape(text: string): string {
  return text.replace(
    /[&<>"']/gu,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c] ?? c,
  )
}

/**
 * The tile.
 *
 * Text is drawn at a size that survives the 64px thumbnail crop as a legible
 * *shape* even when the words are gone — the diagonal band is what reads at that
 * size, and it is the reason the design is a band rather than centred text.
 */
function placeholderSvg(row: ManifestRow): string {
  const { width: w, height: h } = row
  const tone = SHOT_TONE[row.shotKind] ?? borderColour.subtle
  const label = SHOT_LABEL[row.shotKind] ?? row.shotKind

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <rect width="${w}" height="${h}" fill="${brandColour.cream}"/>
  <rect x="0" y="${h * 0.34}" width="${w}" height="${h * 0.32}" fill="${tone}" opacity="0.28"/>
  <rect x="${w * 0.06}" y="${h * 0.06}" width="${w * 0.88}" height="${h * 0.88}"
        fill="none" stroke="${borderColour.subtle}" stroke-width="3"/>
  <g fill="${textColour.body}" font-family="Georgia, 'Times New Roman', serif" text-anchor="middle">
    <text x="${w / 2}" y="${h * 0.44}" font-size="${Math.round(w * 0.038)}"
          letter-spacing="${w * 0.006}" fill="${textColour.muted}">PLACEHOLDER</text>
    <text x="${w / 2}" y="${h * 0.52}" font-size="${Math.round(w * 0.052)}">${escape(label)}</text>
    <text x="${w / 2}" y="${h * 0.575}" font-size="${Math.round(w * 0.03)}"
          fill="${textColour.muted}">${escape(row.slug)}</text>
    <text x="${w / 2}" y="${h * 0.94}" font-size="${Math.round(w * 0.022)}"
          fill="${textColour.muted}">${w} × ${h} — replace with the real photograph</text>
  </g>
</svg>`
}

/**
 * Every tile signs itself, so a placeholder is recognisable as one.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY A MARKER RATHER THAN A FILENAME CONVENTION OR A SIDE-CAR LIST
 *
 * `--check` has to answer "is this file still a stand-in?", and the honest
 * answer has to survive the file being moved, renamed, re-encoded, copied into a
 * CDN or handed to somebody over chat. A `.placeholder.jpg` suffix does not: the
 * fixture cites `lifestyle.jpg`, so the convention would have to be a second
 * name for the same slot. A list of generated paths does not either — the first
 * real photograph dropped in over a placeholder would leave the list saying the
 * slot is fake when it is finished, which is the wrong error to make.
 *
 * A JPEG COM segment travels with the bytes. Every decoder skips it, it costs
 * twenty-odd bytes, and `--check` can read it without `sharp` — which is what
 * lets the gate run somewhere that never installed the toolchain.
 *
 * It is written by hand rather than through `sharp` because sharp exposes EXIF
 * and ICC but not a plain comment, and EXIF on a file destined to be replaced by
 * a photographer's export is a metadata block somebody has to think about.
 * Splicing after SOI is four lines and touches nothing else.
 */
const PLACEHOLDER_MARK = 'TMM-PLACEHOLDER'

/** Insert a COM segment immediately after the SOI marker. */
function signAsPlaceholder(jpeg: Buffer): Buffer {
  const text = Buffer.from(`${PLACEHOLDER_MARK} — generated stand-in, not a photograph`, 'utf8')
  const length = text.length + 2 // the length field counts itself
  const segment = Buffer.concat([
    Buffer.from([0xff, 0xfe, (length >> 8) & 0xff, length & 0xff]),
    text,
  ])
  return Buffer.concat([jpeg.subarray(0, 2), segment, jpeg.subarray(2)])
}

/** Does this file carry the mark? Read from the head; the segment is right after SOI. */
function isPlaceholder(path: string): boolean {
  const head = Buffer.alloc(128)
  const handle = openSync(path, 'r')
  try {
    readSync(handle, head, 0, head.length, 0)
  } finally {
    closeSync(handle)
  }
  return head.toString('latin1').includes(PLACEHOLDER_MARK)
}

type Outcome = 'created' | 'real' | 'placeholder' | 'missing'

async function run(): Promise<void> {
  const checkOnly = process.argv.includes('--check')
  const rows = [...readManifest(), ...FIXTURE_EXTRAS]

  // Required lazily and only when writing, so `--check` needs nothing installed.
  const sharp = checkOnly
    ? undefined
    : ((): (input: Buffer) => { jpeg: (o: object) => { toBuffer: () => Promise<Buffer> } } => {
        try {
          return createRequire(import.meta.url)('sharp') as never
        } catch {
          throw new Error(
            'sharp is not installed. It ships with `next`, so `npm install` at the ' +
              'repository root provides it. Run with --check to list the empty slots ' +
              'without writing anything.',
          )
        }
      })()

  const counts: Record<Outcome, number> = { created: 0, real: 0, placeholder: 0, missing: 0 }

  for (const row of rows) {
    const target = join(PUBLIC_PRODUCTS, row.slug, row.filename)
    const shown = `products/${row.slug}/${row.filename}`

    if (existsSync(target)) {
      if (isPlaceholder(target)) {
        counts.placeholder++
        if (checkOnly) console.log(`  placeholder  ${shown}`)
      } else counts.real++
      continue
    }
    if (checkOnly || sharp === undefined) {
      counts.missing++
      console.log(`  missing      ${shown}`)
      continue
    }

    mkdirSync(dirname(target), { recursive: true })
    const jpeg = await sharp(Buffer.from(placeholderSvg(row)))
      /*
       * Low quality and mozjpeg on purpose. These are flat panels with a little
       * text, and fifty-four of them live in the repository forever — at the
       * quality a photograph deserves they came to 2.8 MB, which is a permanent
       * cost paid for fidelity nobody will ever look at. The real photographs
       * replace these one file at a time and bring their own encoding.
       */
      .jpeg({ quality: 62, mozjpeg: true })
      .toBuffer()
    writeFileSync(target, signAsPlaceholder(jpeg))
    counts.created++
    console.log(`  created      ${shown}`)
  }

  console.log(
    `\n${rows.length} slots — ${counts.real} photographed, ` +
      `${counts.placeholder} placeholder${counts.placeholder === 1 ? '' : 's'}, ` +
      `${counts.created} written, ${counts.missing} empty.`,
  )

  /*
   * `--check` fails on a placeholder as well as on an empty slot, because it is
   * the promotion gate: a page that renders a tile reading PLACEHOLDER is not a
   * page to put in front of a customer. A plain run fails only on an empty slot
   * — it has just written the placeholders, and failing on its own output would
   * make the exit code useless.
   */
  const failing = checkOnly ? counts.missing + counts.placeholder : counts.missing
  if (failing > 0) process.exitCode = 1
}

if (process.argv[1] !== undefined && import.meta.filename === resolve(process.argv[1])) {
  await run()
}

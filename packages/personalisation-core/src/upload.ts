/**
 * §14.4 step 2 — type and size validation.
 *
 * > "Customer uploads are **the largest untrusted-input surface on the site**
 * >  and the largest source of production failures."
 *
 * > Step 2: "Allow-list of JPEG, PNG, HEIC, WEBP. Maximum 15 MB. **Content type
 * >  verified by inspecting the file, not by trusting the extension.**"
 *
 * That last clause is the whole reason this file exists rather than a one-line
 * check on a header. `Content-Type` and the filename are both supplied by the
 * client; the bytes are not. A `.png` that is actually an HTML document, served
 * back from our own origin, is stored XSS — and the proofing queue (§14.5) opens
 * customer uploads in a staff browser, so the victim is an admin session.
 *
 * Pure, zero-dependency, and runs on the first few bytes of a file. The browser
 * calls it before uploading so the customer learns immediately; the server calls
 * it again on the stored object, because the browser's answer is a courtesy and
 * not evidence (§27.2).
 */

import { MAX_UPLOAD_BYTES } from './validate.ts'

/**
 * The formats the pipeline accepts.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * HEIC IS ACCEPTED — OQ21, ruled 2026-07-29
 *
 * §14.4 step 2 lists "JPEG, PNG, HEIC, WEBP". The published contract had
 * enumerated only the first, second and fourth, and this file followed the
 * contract because §43.4 makes it the source. That disagreement was OQ21.
 *
 * It mattered more than a list entry suggests: **HEIC has been the iPhone
 * camera default since iOS 11**, so the omission refused a segment of customers
 * — not an edge case — at the single interaction that sells the product (§19).
 *
 * **Ruled: accept, with server-side transcoding.** `openapi.yaml` now lists
 * `image/heic` and `image/heif`, and this list follows it.
 *
 * WHAT ACCEPTING OBLIGES, and it is not optional. No browser outside Safari
 * renders HEIC, so the studio's live preview (E4.5) and the staff proofing
 * queue (§14.5) would both show an empty box if the bytes were stored as they
 * arrived. **Step 6 of §14.4's pipeline must transcode HEIC to JPEG before any
 * derivative is generated** — `TRANSCODE_REQUIRED_TYPES` below is that
 * obligation stated where the allow-list can be read next to it, so the two
 * cannot drift.
 *
 * STILL OWED: the codec (`libheif`, or `sharp` built with HEIF support) is a
 * dependency the artefact pipeline does not yet have, and **HEVC is patent-
 * encumbered** — a licensing question worth answering before launch rather than
 * after. Tracked as OQ23. Until that lands, `requiresTranscode()` tells the
 * caller what is needed and the pipeline must refuse rather than store bytes no
 * staff member can see.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export const ACCEPTED_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
] as const

export type AcceptedMimeType = (typeof ACCEPTED_MIME_TYPES)[number]

/**
 * Accepted formats that **cannot be served as uploaded**.
 *
 * Separate from the allow-list rather than folded into it, because they are
 * different questions: "may a customer send this?" and "can anyone else see it?"
 * A format can be legitimate input and still be unusable output, and HEIC is
 * exactly that case.
 */
export const TRANSCODE_REQUIRED_TYPES = ['image/heic', 'image/heif'] as const

/**
 * Does this upload need transcoding before a preview or proof can show it?
 *
 * Callers in the artefact pipeline (E4.5, E5.3) must consult this. Storing a
 * HEIC and generating derivatives from it produces a proofing queue of empty
 * boxes — and the staff member seeing them cannot tell a broken image from a
 * bad photograph.
 */
export function requiresTranscode(mimeType: string): boolean {
  return (TRANSCODE_REQUIRED_TYPES as readonly string[]).includes(mimeType)
}

/**
 * Formats the sniffer can name but the pipeline will not take. Naming them is
 * what turns a dead end into a remedy (§33.2).
 *
 * HEIC left this list when OQ21 was ruled. GIF and SVG remain, for unrelated
 * reasons: GIF is animation the print pipeline cannot use, and SVG carries
 * executable content (§30.1).
 */
export const RECOGNISED_BUT_REJECTED = ['image/gif', 'image/svg+xml'] as const

export const UPLOAD_REFUSAL_CODES = {
  TYPE_NOT_ALLOWED: 'type_not_allowed',
  FILE_TOO_LARGE: 'file_too_large',
  EMPTY_FILE: 'empty_file',
  CONTENT_DOES_NOT_MATCH_TYPE: 'content_does_not_match_type',
  UNRECOGNISED_CONTENT: 'unrecognised_content',
} as const

export type UploadRefusalCode =
  (typeof UPLOAD_REFUSAL_CODES)[keyof typeof UPLOAD_REFUSAL_CODES]

/** §33.2 — the problem *and* the remedy, on every refusal. */
export type UploadRefusal = {
  readonly code: UploadRefusalCode
  readonly problem: string
  readonly remedy: string
}

export type UploadDecision =
  | { readonly ok: true; readonly mimeType: AcceptedMimeType }
  | { readonly ok: false; readonly refusal: UploadRefusal }

/**
 * How many leading bytes the sniffer needs.
 *
 * Twelve covers every signature below: WEBP's is a `RIFF` at 0 plus a `WEBP` at
 * 8, and ISO-BMFF (`ftyp`, which is how HEIC identifies itself) sits at 4.
 * Stated as a constant so a caller reading a byte range from object storage asks
 * for the right amount rather than guessing — or downloading 15 MB to look at
 * the first four.
 */
export const SNIFF_BYTES = 12

const ASCII = (text: string): readonly number[] =>
  [...text].map((character) => character.charCodeAt(0))

function startsWith(bytes: Uint8Array, signature: readonly number[], offset = 0): boolean {
  if (bytes.length < offset + signature.length) return false
  return signature.every((byte, index) => bytes[offset + index] === byte)
}

/**
 * What these bytes actually are, by signature — never by extension or header.
 *
 * Returns `null` when nothing matches, which is treated as a refusal rather than
 * as "probably fine". An allow-list that falls open on the unknown case is not
 * an allow-list.
 */
export function sniffMimeType(bytes: Uint8Array): string | null {
  // JPEG — SOI marker followed by any segment marker.
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg'

  // PNG — the 8-byte signature, including the CRLF/EOF bytes that exist
  // specifically to detect a file mangled by a text-mode transfer.
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png'

  // WEBP — a RIFF container whose form type is WEBP. Both halves are checked:
  // `RIFF` alone is also WAV and AVI.
  if (startsWith(bytes, ASCII('RIFF')) && startsWith(bytes, ASCII('WEBP'), 8)) {
    return 'image/webp'
  }

  // GIF — recognised so it can be refused by name rather than as "unknown".
  if (startsWith(bytes, ASCII('GIF87a')) || startsWith(bytes, ASCII('GIF89a'))) {
    return 'image/gif'
  }

  // ISO base media format: a `ftyp` box at offset 4. HEIC's brands are `heic`,
  // `heix`, `hevc`, `mif1` and `msf1`. This is the iPhone default, so getting a
  // useful message out of it is worth the extra branch — see OQ21.
  if (startsWith(bytes, ASCII('ftyp'), 4)) {
    const brand = String.fromCharCode(...[...bytes.slice(8, 12)])
    if (['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1'].includes(brand)) return 'image/heic'
    return null
  }

  // SVG is XML, so it has no binary signature — and it is the one image format
  // that is also a script host. Detected by its opening tag and always refused;
  // an SVG served from our own origin with a customer's `<script>` in it is
  // stored XSS against the staff session that opens the proofing queue.
  const head = String.fromCharCode(...[...bytes.slice(0, SNIFF_BYTES)]).trimStart()
  if (head.startsWith('<?xml') || head.startsWith('<svg')) return 'image/svg+xml'

  return null
}

/**
 * §14.4 step 2, in full: the declared type is on the allow-list, the size is
 * within the cap, and — when bytes are available — the content agrees with the
 * declaration.
 *
 * `bytes` is optional because this runs at two moments. Before the upload, only
 * the declared type and size exist, and refusing early saves the customer a
 * 15 MB round trip on a file that was never going to be accepted. After the
 * upload, the bytes exist and are the only thing that counts.
 */
export function decideUpload(input: {
  readonly declaredType: string
  readonly byteSize: number
  readonly bytes?: Uint8Array
}): UploadDecision {
  const { declaredType, byteSize, bytes } = input

  if (!Number.isInteger(byteSize) || byteSize <= 0) {
    return refuse(
      UPLOAD_REFUSAL_CODES.EMPTY_FILE,
      'The file is empty.',
      'Choose a photograph and try again.',
    )
  }

  if (byteSize > MAX_UPLOAD_BYTES) {
    return refuse(
      UPLOAD_REFUSAL_CODES.FILE_TOO_LARGE,
      `The file is ${megabytes(byteSize)}MB; the limit is ${megabytes(MAX_UPLOAD_BYTES)}MB.`,
      'Most phones can share a smaller copy — choose "Medium" or "Large" rather than "Actual Size". ' +
        'A smaller file still prints well as long as it stays above the resolution shown for this area.',
    )
  }

  if (!(ACCEPTED_MIME_TYPES as readonly string[]).includes(declaredType)) {
    return refuse(
      UPLOAD_REFUSAL_CODES.TYPE_NOT_ALLOWED,
      explainType(declaredType),
      remedyForType(declaredType),
    )
  }

  if (bytes === undefined) {
    return { ok: true, mimeType: declaredType as AcceptedMimeType }
  }

  const actual = sniffMimeType(bytes)

  if (actual === null) {
    return refuse(
      UPLOAD_REFUSAL_CODES.UNRECOGNISED_CONTENT,
      'This file is not a photograph we can read.',
      'Upload a JPEG, PNG or WEBP image. If you renamed a file to end in .jpg, that changes the ' +
        'name but not the contents.',
    )
  }

  if (actual !== declaredType) {
    // The interesting case, and the reason step 2 says "by inspecting the file".
    // A file claiming `image/png` whose bytes are HTML is the classic stored-XSS
    // upload, and the proofing queue opens customer uploads in a staff browser.
    return refuse(
      UPLOAD_REFUSAL_CODES.CONTENT_DOES_NOT_MATCH_TYPE,
      `The file says it is ${declaredType} but its contents are ${describe(actual)}.`,
      'Re-export or re-save the image in the format you meant, rather than renaming it.',
    )
  }

  return { ok: true, mimeType: actual as AcceptedMimeType }
}

function refuse(code: UploadRefusalCode, problem: string, remedy: string): UploadDecision {
  return { ok: false, refusal: { code, problem, remedy } }
}

function megabytes(bytes: number): string {
  return (bytes / (1024 * 1024)).toFixed(1)
}

function describe(mimeType: string): string {
  return mimeType === 'image/svg+xml' ? 'an SVG drawing' : mimeType
}

function explainType(declared: string): string {
  if (declared === 'image/gif') return 'GIFs are not supported.'
  if (declared === 'image/svg+xml') return 'SVG drawings are not supported.'
  return `${declared} files are not supported.`
}

/**
 * The remedy is per-format on purpose.
 *
 * "Unsupported file" is a dead end. "Your iPhone is saving photos as HEIC —
 * here is the setting" is something the customer can act on in thirty seconds,
 * and §33.2 requires the difference.
 */
function remedyForType(declared: string): string {
  if (declared === 'image/svg+xml') {
    return 'Export the artwork as a PNG at the size shown for this area, and upload that instead.'
  }
  if (declared === 'image/gif') {
    return 'Save a single frame as a JPEG or PNG and upload that — a printed gift cannot animate.'
  }
  // HEIC and HEIF are absent from this function deliberately: they are accepted
  // now (OQ21), so a customer never reaches a refusal for them.
  return 'Upload a JPEG, PNG, WEBP or HEIC image.'
}

/**
 * The storage key for an upload.
 *
 * **Nothing the customer supplied appears in it** — not the filename, not the
 * declared type. A filename in a storage key is a path traversal
 * (`../../avatars/admin.png`), a collision, and a privacy leak all at once:
 * §19's redaction list exists because people name files things like
 * `divorce-settlement-scan.jpg`, and object keys turn up in logs and CDN access
 * records.
 *
 * The extension is derived from the *accepted* type rather than carried over, so
 * it is always one of three known values.
 */
export function storageKeyFor(input: {
  readonly assetId: string
  readonly mimeType: AcceptedMimeType
  /** `quarantine` until the scan passes (§14.4 step 3); `originals` afterwards. */
  readonly prefix: 'quarantine' | 'originals'
}): string {
  return `${input.prefix}/${input.assetId}.${EXTENSIONS[input.mimeType]}`
}

/**
 * Accepted type → the extension its key carries.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * EVERY ACCEPTED TYPE APPEARS HERE, AND THE `Record` IS WHY
 *
 * This was a partial object literal covering JPEG, PNG and WEBP. When OQ21 was
 * ruled and HEIC joined `ACCEPTED_MIME_TYPES`, the lookup for a HEIC upload
 * returned `undefined` and `storageKeyFor` produced `quarantine/<id>.undefined`
 * — a real key, silently wrong, for the format the iPhone camera defaults to.
 *
 * Typing it as `Record<AcceptedMimeType, string>` makes the next addition to the
 * allow-list a compile error instead. That is the only reason this constant is
 * declared separately rather than inlined at the one call site: an inline
 * literal cannot be given a type that fails the build.
 * ─────────────────────────────────────────────────────────────────────────────
 */
const EXTENSIONS: Record<AcceptedMimeType, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'image/heif': 'heif',
}

/**
 * The two derivatives §14.4 step 7 produces, and where each one lives.
 *
 * **Not interchangeable, which is why they get different prefixes rather than a
 * suffix on one.** §10 gives them different buckets and different security
 * postures: the preview is a web-sized derivative the studio and the proof
 * render from, and the print master is the full-resolution colour-converted file
 * that production consumes and **every read of which is audit-logged**.
 *
 * Folding them into one prefix is how a web-sized preview ends up on a t-shirt,
 * and how a print master ends up served without an audit row.
 */
export const DERIVATIVE_KINDS = {
  /** WebP. Web-sized, EXIF-free, safe to hand to a browser behind a signed read. */
  PREVIEW: 'preview',
  /** Full resolution in the template's colour profile. Production only. */
  PRINT_MASTER: 'print_master',
} as const

export type DerivativeKind = (typeof DERIVATIVE_KINDS)[keyof typeof DERIVATIVE_KINDS]

/**
 * The storage key for a derivative.
 *
 * Same rule as `storageKeyFor`: nothing the customer supplied appears in it.
 *
 * The print master's extension is TIFF rather than PNG because it is the
 * colour-converted file — PNG has no CMYK, so a print master written as PNG is
 * one that silently lost the colour conversion §14.4 step 7 performed. The
 * profile itself travels embedded in the file; it is not encoded in the key,
 * because a template's profile can change and a key must not.
 */
export function derivativeKeyFor(input: {
  readonly assetId: string
  readonly kind: DerivativeKind
}): string {
  return input.kind === DERIVATIVE_KINDS.PREVIEW
    ? `previews/${input.assetId}.webp`
    : `artefacts/print-masters/${input.assetId}.tif`
}

/**
 * How long a signed upload URL stays valid, in seconds.
 *
 * Five minutes. §14.4 calls it "a short-lived signed URL" without a figure, so
 * the number is chosen here: long enough for a 15 MB upload on a slow Indian
 * mobile connection (roughly 4 minutes at 0.5 Mbit/s), short enough that a URL
 * copied out of a browser's network tab is useless by the time it is shared.
 */
export const UPLOAD_URL_TTL_SECONDS = 300

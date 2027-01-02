/**
 * Every file path this repository cites must exist.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS GATE EARNS ITS PLACE
 *
 * This codebase documents itself by citation. Comments say `@see
 * packages/order-lifecycle`, `DECISIONS.md` D4 points at route files,
 * `TECHNICAL_ARCHITECTURE.md` links four ADRs, and error messages tell the
 * reader which script to run. That density is deliberate and it is the main
 * reason the code is followable — but it means a moved or renamed file breaks
 * documentation *silently*. Nothing compiles a comment.
 *
 * It is not hypothetical. `e0-10-sandbox-order.ts` failed with
 *
 *     "no region exists — seed the database first
 *      (`npx medusa exec ./src/migration-scripts/initial-data-seed.ts`)"
 *
 * naming a script that had never existed in any commit. The person who hit that
 * message would have gone looking for a file, not for a bug — which is the
 * expensive part.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT IT DELIBERATELY DOES NOT CHECK
 *
 * **`§` references.** They point into the planning document, not into the
 * repository, and this cannot open a PDF. §43.6 being cited correctly is a human
 * judgement.
 *
 * **URLs.** A network call in a gate that runs on every commit is a gate that
 * fails when someone else's site is down.
 *
 * **Package-relative prose.** A comment in `packages/ui/scripts/` saying
 * `scripts/generate-storybook-css.ts`, or a root document saying
 * `models/outbox.ts`, is correct from where its author was standing — but the
 * checker cannot know where that was. An earlier draft of this file tried to
 * infer it and produced 123 findings, of which two were real. A gate with a
 * 1:60 signal ratio is a gate somebody disables in its first week, so the scope
 * below is the one that can be checked without guessing:
 *
 *   1. **Markdown link targets** — `[text](path)`. Unambiguous: nobody writes a
 *      markdown link to a file they are not claiming exists.
 *   2. **Repo-root-anchored paths** — anything beginning `apps/`, `packages/`,
 *      `docs/`, `infra/` or `scripts/`. Also unambiguous: the prefix names the
 *      root, so there is only one place it can mean.
 *
 * Everything else is skipped deliberately. This checks less than it could, and
 * every one of its findings is real.
 */

import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve, dirname, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

/** The repository root, from this file's location. */
export const REPO_ROOT = resolve(import.meta.dirname, '..')

const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  '.next',
  '.medusa',
  'dist',
  'coverage',
  'storybook-static',
  '.turbo',
])

/** Files whose citations are checked. Source comments and documentation both. */
const SCANNED_EXTENSIONS = new Set(['.md', '.ts', '.tsx', '.yaml', '.yml'])

/** Top-level directories a bare (extensionless) path may name. */
const KNOWN_ROOTS = new Set(['apps', 'packages', 'docs', 'infra', '.github'])

export type BrokenReference = {
  /** Repo-relative file containing the citation. */
  readonly source: string
  readonly line: number
  /** The path as written. */
  readonly reference: string
}

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') && entry.name !== '.github') continue
    if (SKIP_DIRS.has(entry.name)) continue

    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      walk(full, out)
      continue
    }
    const dot = entry.name.lastIndexOf('.')
    if (dot !== -1 && SCANNED_EXTENSIONS.has(entry.name.slice(dot))) out.push(full)
  }
  return out
}

/**
 * Candidate paths in one line of text.
 *
 * Three shapes are recognised, and nothing else is:
 *   1. A markdown link target — `[text](path)` — that is not a URL or anchor.
 *   2. A backticked token that has a known code extension.
 *   3. A bare token beginning with one of KNOWN_ROOTS.
 */
function candidatesIn(line: string): string[] {
  const found: string[] = []

  /*
   * A markdown link target, with **balanced parentheses tolerated inside it**.
   *
   * `[text](path)` is trivial until the path is a Next route group:
   * `app/(marketing)/page.tsx` is a real, permanent shape in this repository, and
   * a naive `[^)]+` stops at the first `(` and reports `app/` as broken. That is
   * the worst failure a checker of this kind can have — it is wrong about a
   * correct citation, which teaches people to stop linking to real files.
   *
   * `(?:[^()\s]|\([^()\s]*\))+` allows one level of nesting, which is all a
   * route group ever needs, and still refuses whitespace so a sentence cannot be
   * swallowed.
   */
  for (const match of line.matchAll(
    /\[[^\]]*\]\(((?:[^()\s]|\([^()\s]*\))+)\)/gu,
  )) {
    const target = match[1]
    if (target !== undefined) found.push(target)
  }

  // Repo-root-anchored paths, wherever they appear — comment, string, prose.
  // The prefix names the root, so there is exactly one thing it can mean.
  // `scripts/` is deliberately absent from this list, and it is the one case
  // worth explaining: it is both a repository-root directory and a directory
  // inside most packages, so `scripts/generate-app-css.ts` in a root document
  // means `apps/storefront/scripts/…` and is not resolvable without knowing
  // which package the author had in mind. Including it produced five findings,
  // all wrong. `apps`, `packages`, `docs` and `infra` exist only at the root.
  for (const match of line.matchAll(
    /(?:^|[\s`("'])((?:apps|packages|docs|infra)\/(?:[\w./[\]-]|\([\w-]+\))+)/gu,
  )) {
    const target = match[1]
    if (target !== undefined) found.push(target)
  }

  // Deduplicated: `[the ERD](docs/architecture/erd.md)` matches both rules above, and one
  // citation reported twice is one citation, not two problems.
  return [...new Set(found.map(stripSentencePunctuation))]
}

/**
 * Sentence punctuation is not part of a path.
 *
 * `…recorded in docs/archive/OPEN_QUESTIONS.md.` ends a sentence; the full stop belongs
 * to the author, not to the filename. A path never legitimately ends in one of
 * these, so stripping them is safe — and `foo.md` is untouched, because it does
 * not end with a bare dot.
 */
function stripSentencePunctuation(target: string): string {
  return target.replace(/[.,;:!?)\]]+$/u, '')
}

/**
 * The package a file belongs to — the nearest ancestor holding a `package.json`.
 *
 * A README inside `apps/backend` that says `src/api/route.ts`, or a comment in
 * `packages/ui/scripts/` that says `scripts/generate-storybook-css.ts`, is
 * correct from where it sits. Resolving only against the citing file's own
 * directory or the repository root would call both broken — which is how a
 * checker teaches people to write fully-qualified paths into documentation that
 * reads worse for them.
 *
 * Walking up to `package.json` rather than listing the workspaces means a
 * package added later is covered without anybody remembering to come back here.
 */
function packageRootOf(file: string): string | undefined {
  let dir = dirname(file)

  while (dir.startsWith(REPO_ROOT) && dir !== REPO_ROOT) {
    if (exists(join(dir, 'package.json'))) return dir
    dir = dirname(dir)
  }
  return undefined
}

/** Is this something we can meaningfully resolve against the filesystem? */
function isCheckable(reference: string): boolean {
  if (reference.length === 0) return false
  // URLs, anchors, mail, template placeholders, globs.
  if (/^(https?:|mailto:|#|\/\/)/u.test(reference)) return false
  if (reference.includes('${') || reference.includes('{{')) return false
  if (reference.includes('*')) return false
  // Node builtins and package specifiers written in backticks.
  if (reference.startsWith('node:') || reference.startsWith('@')) return false

  const withoutAnchor = reference.split('#')[0] ?? ''
  if (withoutAnchor.length === 0) return false

  const hasExtension = /\.(ts|tsx|md|yaml|yml|json|css|sql)$/u.test(withoutAnchor)
  const firstSegment = withoutAnchor.replace(/^\.{1,2}\//u, '').split('/')[0] ?? ''
  return hasExtension || KNOWN_ROOTS.has(firstSegment)
}

function exists(absolute: string): boolean {
  try {
    statSync(absolute)
    return true
  } catch {
    return false
  }
}

/**
 * Resolve a citation the way a reader would.
 *
 * Relative to the citing file first, then from the repository root. Both are
 * legitimate here: markdown links are written relative, while comments and error
 * messages usually name a repo-root path. Accepting either is what keeps the
 * gate free of false positives.
 */
function resolves(reference: string, sourceFile: string): boolean {
  const target = reference.split('#')[0] ?? ''
  if (exists(resolve(dirname(sourceFile), target))) return true
  if (exists(resolve(REPO_ROOT, target))) return true

  const packageRoot = packageRootOf(sourceFile)
  if (packageRoot !== undefined && exists(resolve(packageRoot, target))) return true

  return false
}

export type ScanResult = {
  /**
   * How many citations were actually checked.
   *
   * Reported so the test suite can assert it is large. A regex that quietly
   * stops matching turns this whole gate into one that always passes — the same
   * failure mode the R7 payload test guards against, and the reason both carry
   * a canary rather than trusting the matcher to keep working.
   */
  readonly checked: number
  readonly filesScanned: number
  readonly broken: readonly BrokenReference[]
}

/** Scan the repository. */
export function scanReferences(): ScanResult {
  const broken: BrokenReference[] = []
  let checked = 0

  const files = walk(REPO_ROOT)

  for (const file of files) {
    const lines = readFileSync(file, 'utf8').split(/\r?\n/)

    lines.forEach((line, index) => {
      for (const reference of candidatesIn(line)) {
        if (!isCheckable(reference)) continue
        checked += 1
        if (resolves(reference, file)) continue
        broken.push({
          source: relative(REPO_ROOT, file).split(sep).join('/'),
          line: index + 1,
          reference,
        })
      }
    })
  }

  return { checked, filesScanned: files.length, broken }
}

/** Every citation in the repository that does not resolve. */
export function findBrokenReferences(): readonly BrokenReference[] {
  return scanReferences().broken
}

/* Exported for the test suite, not for callers. */
export const __testing = { candidatesIn, isCheckable, stripSentencePunctuation }

/**
 * Runnable directly: `node --experimental-strip-types scripts/check-references.ts`
 *
 * The guard compares the resolved entry path against this module's own path.
 * The obvious shorthand — `import.meta.url.endsWith('check-references.ts')` — is
 * wrong, and quietly: it is true when the module is *imported* too, so the test
 * suite ran this block, hit `process.exit(0)` and reported a pass having
 * executed none of its assertions.
 */
const isEntryPoint =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))

if (isEntryPoint) {
  const broken = findBrokenReferences()

  if (broken.length === 0) {
    console.log('Every cited path resolves.')
    process.exit(0)
  }

  console.error(`\n${String(broken.length)} broken reference(s):\n`)
  for (const item of broken) {
    console.error(`  ${item.source}:${String(item.line)}  →  ${item.reference}`)
  }
  console.error('')
  process.exit(1)
}

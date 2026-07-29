/**
 * Fails if `src/generated.ts` is not what `openapi.yaml` currently produces.
 *
 * §43.4: *"Types generated for both sides; CI fails on divergence."* This is the
 * spec-to-types half of that sentence. The types-to-implementation half is
 * `src/contract-parity.test.ts`.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY NOT `git diff --exit-code`
 *
 * Because it answers a different question. `git diff` asks "has this file been
 * edited since the last commit", which is true for a legitimate in-progress
 * change and false for a `generated.ts` that was committed already stale. What
 * has to be checked is "does this file match the spec **right now**", which
 * means regenerating and comparing — independent of git state, and identical on
 * a developer's machine and on a clean CI checkout.
 *
 * The regenerated copy goes to a temp path and is deleted, so running the check
 * never leaves the working tree different from how it found it.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * Run: `npm run check --workspace @tmm/contracts`
 */

import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const packageRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const spec = join(packageRoot, 'openapi.yaml')
const committed = join(packageRoot, 'src', 'generated.ts')

const scratch = mkdtempSync(join(tmpdir(), 'tmm-contracts-'))
const fresh = join(scratch, 'generated.ts')

try {
  execFileSync(
    process.execPath,
    [
      join(packageRoot, '..', '..', 'node_modules', 'openapi-typescript', 'bin', 'cli.js'),
      spec,
      '-o',
      fresh,
    ],
    { stdio: ['ignore', 'ignore', 'inherit'] },
  )

  /* Line endings are normalised before comparing. A Windows checkout with
   * `core.autocrlf` on would otherwise fail this check on every line of an
   * otherwise identical file — a gate that fails for a reason nobody can act on
   * is a gate that gets deleted. */
  const normalise = (text) => text.replace(/\r\n/g, '\n')

  const before = normalise(readFileSync(committed, 'utf8'))
  const after = normalise(readFileSync(fresh, 'utf8'))

  if (before === after) {
    console.log('✓ src/generated.ts matches openapi.yaml')
  } else {
    console.error('')
    console.error('✗ src/generated.ts does not match openapi.yaml.')
    console.error('')
    console.error('  openapi.yaml is the source of truth (§43.4). Regenerate and commit:')
    console.error('')
    console.error('      npm run generate --workspace @tmm/contracts')
    console.error('')

    /* The first differing line, so the failure names something rather than
     * asking the reader to diff 800 lines by eye. */
    const beforeLines = before.split('\n')
    const afterLines = after.split('\n')
    const at = beforeLines.findIndex((line, index) => line !== afterLines[index])
    if (at !== -1) {
      console.error(`  First difference at line ${at + 1}:`)
      console.error(`    committed: ${beforeLines[at] ?? '<end of file>'}`)
      console.error(`    generated: ${afterLines[at] ?? '<end of file>'}`)
      console.error('')
    }

    process.exit(1)
  }
} finally {
  rmSync(scratch, { recursive: true, force: true })
}

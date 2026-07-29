/**
 * Fails if the source reads an environment variable that no `.env.example`
 * documents — and if anything in `packages/` reads the environment at all.
 *
 * §30.1 and roadmap E0.11 put secrets in a secret manager and out of the
 * repository. That rule is only workable if something in the repository still
 * records *which* variables exist, because the alternative is a fresh clone that
 * cannot be run without asking someone. The `.env.example` files are that
 * record, and a record with no gate on it is a record that rots: the failure
 * mode is a deploy that starts, serves traffic, and is missing one variable
 * whose absence only shows up on the checkout path.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS CHECK IS ONE-DIRECTIONAL
 *
 * It fails on a variable the source reads and the example omits. It does **not**
 * fail on a variable the example documents and the source never reads, because
 * that is a legitimate and common case: `REDIS_URL` and
 * `AUTH_MFA_ENCRYPTION_KEY` are read by Medusa's own modules, not by anything we
 * wrote. A symmetric check would either fail on those or need an allowlist that
 * grows every time a dependency reads an environment variable — and an
 * allowlist nobody prunes is a check nobody trusts.
 *
 * The asymmetry is the honest one. An undocumented variable breaks a deploy; a
 * documented variable nobody reads costs a line in a file.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * Run: `npm run check:env`
 */

import { readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** Directories never worth walking. `dist` and `.next` hold generated copies of source already scanned. */
const SKIP_DIRS = new Set([
  'node_modules',
  'dist',
  '.next',
  '.medusa',
  'coverage',
  '.turbo',
  'storybook-static',
  '.git',
])

const SOURCE_EXTENSIONS = ['.ts', '.tsx', '.mjs', '.js', '.cjs']

/**
 * Variables every Node process may read, documented nowhere because they are not
 * ours to document. `NODE_ENV` and `CI` are set by the runtime and the runner;
 * `TEST_TYPE` selects a Jest project inside the backend's own config.
 */
const AMBIENT = new Set(['NODE_ENV', 'CI', 'TEST_TYPE'])

/** `process.env.FOO`, `process.env['FOO']` and `process.env["FOO"]`. */
const ENV_READ = /process\.env(?:\.([A-Z_][A-Z0-9_]*)|\[\s*['"]([A-Z_][A-Z0-9_]*)['"]\s*\])/g

function walk(dir, found = []) {
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry)) continue
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) {
      walk(full, found)
    } else if (SOURCE_EXTENSIONS.some((extension) => entry.endsWith(extension))) {
      found.push(full)
    }
  }
  return found
}

/** The variable names an example file assigns, commented-out lines included — a documented optional is still documented. */
function documentedIn(exampleFile) {
  let text
  try {
    text = readFileSync(exampleFile, 'utf8')
  } catch {
    return null
  }
  const names = new Set()
  for (const line of text.split('\n')) {
    const match = /^\s*#?\s*([A-Z_][A-Z0-9_]*)\s*=/.exec(line)
    if (match !== null) names.add(match[1])
  }
  return names
}

const problems = []

/* ---- apps: every read must be documented by that app's example ------------ */

const appsDir = join(repoRoot, 'apps')
for (const app of readdirSync(appsDir)) {
  const appRoot = join(appsDir, app)
  if (!statSync(appRoot).isDirectory() || SKIP_DIRS.has(app)) continue

  const reads = new Map()
  for (const file of walk(appRoot)) {
    const text = readFileSync(file, 'utf8')
    for (const match of text.matchAll(ENV_READ)) {
      const name = match[1] ?? match[2]
      if (AMBIENT.has(name)) continue
      if (!reads.has(name)) reads.set(name, relative(repoRoot, file).split(sep).join('/'))
    }
  }

  if (reads.size === 0) continue

  const documented = documentedIn(join(appRoot, '.env.example'))
  if (documented === null) {
    problems.push(
      `apps/${app} reads ${reads.size} environment variable(s) and has no .env.example.\n` +
        `    ${[...reads.keys()].sort().join(', ')}`,
    )
    continue
  }

  for (const [name, where] of [...reads].sort()) {
    if (!documented.has(name)) {
      problems.push(`apps/${app}/.env.example does not document \`${name}\`, read at ${where}`)
    }
  }
}

/* ---- packages: must not read the environment at all ----------------------- */

/*
 * TECHNICAL_ARCHITECTURE.md §1 principle 2 — the domain packages are pure: no
 * I/O, no framework, no vendor import, no clock. The environment is all four at
 * once. A rule that reads a feature flag out of `process.env` is a rule that
 * behaves differently in a test than in production, which is the exact property
 * these packages exist not to have.
 */
for (const file of walk(join(repoRoot, 'packages'))) {
  const text = readFileSync(file, 'utf8')
  for (const match of text.matchAll(ENV_READ)) {
    const name = match[1] ?? match[2]
    problems.push(
      `${relative(repoRoot, file).split(sep).join('/')} reads \`process.env.${name}\`. ` +
        `The domain packages are pure (§1 principle 2) — pass the value in as an argument instead.`,
    )
  }
}

/* ---- report --------------------------------------------------------------- */

if (problems.length > 0) {
  console.error('\n✗ environment documentation is out of date\n')
  for (const problem of problems) console.error(`  - ${problem}`)
  console.error(
    '\n  Add the variable to the app\'s .env.example with a placeholder and a comment ' +
      'saying what it is for. Never a real value — that file is committed.\n',
  )
  process.exit(1)
}

console.log('✓ every environment variable the source reads is documented in a .env.example')

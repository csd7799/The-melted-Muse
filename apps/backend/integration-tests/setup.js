/**
 * Jest's `setupFiles` entry, referenced by `jest.config.js`.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS FILE HAS TO EXIST BEFORE ANY BACKEND TEST CAN RUN
 *
 * `jest.config.js` has always listed `./integration-tests/setup.js`, but the
 * file was never created — Medusa's scaffold ships the config and leaves the
 * setup to the project. Jest treats a missing `setupFiles` entry as a
 * configuration error and refuses to start, so `test:unit`, `test:integration:*`
 * and every future backend suite failed identically with a validation error
 * rather than a test failure. That is why the backend had no tests: not because
 * none were written, but because none could be run.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * WHAT IT DOES
 *
 * MikroORM registers entity metadata in a process-global store. Jest gives each
 * test file a fresh module registry but the same process, so a second file that
 * loads a model re-registers entities the first file already registered, and
 * MikroORM throws on the duplicate. Clearing the store before each file makes
 * the registration idempotent across the suite.
 *
 * This runs for unit tests too, where no model may be loaded at all. That is
 * harmless — clearing an empty store costs nothing — and it keeps one setup
 * file for all three TEST_TYPEs rather than three that can drift apart.
 */

const { MetadataStorage } = require("@mikro-orm/core")

MetadataStorage.clear()

import { DEFAULT_HOME_ORDER, type HomeOrder } from '../features/home/section-order.ts';

/**
 * Feature flags.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * ENVIRONMENT VARIABLES TODAY, GROWTHBOOK LATER — AND THE SEAM IS THE POINT
 *
 * `TECHNICAL_ARCHITECTURE.md` §21 names GrowthBook, "so incomplete work ships
 * dark and risky features switch off without a deployment — this is also how
 * §10.1a's two homepage orders both ship (roadmap I9)."
 *
 * GrowthBook is not installed and installing it to serve one boolean would be a
 * dependency, an SDK key, a network call in the render path and a vendor, bought
 * for a flag the owner flips perhaps twice. So the flag is an environment
 * variable and every caller goes through this module — which is what makes the
 * swap a change to these two functions rather than a search across the app.
 *
 * WHAT THE ENVIRONMENT VARIABLE COSTS, STATED PLAINLY: switching the homepage
 * order needs a redeploy, which is exactly what §21 says a flag should avoid. At
 * one operator and a sequential observation (§35.2 forbids an A/B test below
 * ~5,000 sessions a month, so this is not one), a redeploy per switch is
 * acceptable. It stops being acceptable the moment a flag needs to be switched
 * during an incident, and that is when this module grows a client.
 *
 * NOT `NEXT_PUBLIC_`. These are read on the server, in a server component. A
 * `NEXT_PUBLIC_` variable is compiled into the browser bundle, and a flag that
 * ships to the client is a flag that tells a competitor what is being tested.
 *
 * READ AT CALL TIME, never at module scope: Next inlines module-scope
 * `process.env` reads into the build, which would bake a build-machine value
 * into an artefact meant to deploy to two environments.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * @see TECHNICAL_ARCHITECTURE.md §21 — feature flags
 * @see IMPLEMENTATION_ROADMAP.md I9 — both homepage orders behind a flag
 * @see §35.2 — no A/B tests below ~5,000 sessions a month
 */

/**
 * Which of §10.1a's two homepage orders to render.
 *
 * Anything other than the two known values falls back to the default rather than
 * throwing. A typo in a deployment variable must not take the homepage down —
 * and the failure it would otherwise cause is a 500 on the one page that decides
 * whether a first-time visitor stays.
 */
export function homeOrder(): HomeOrder {
  const configured = process.env['TMM_HOME_SECTION_ORDER'];
  if (configured === 'original') return 'original';
  if (configured === 'revised') return 'revised';
  return DEFAULT_HOME_ORDER;
}

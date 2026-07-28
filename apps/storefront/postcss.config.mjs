/**
 * Tailwind CSS v4 is a PostCSS plugin — there is no `tailwind.config.js`.
 * The theme lives in CSS, in the `@theme` block of `app/globals.css`, which is
 * generated from `@tmm/design-tokens` by `scripts/generate-app-css.ts`.
 *
 * @see TECHNICAL_ARCHITECTURE.md §3.1 — Tailwind CSS v4
 */
const config = {
  plugins: {
    '@tailwindcss/postcss': {},
  },
};

export default config;

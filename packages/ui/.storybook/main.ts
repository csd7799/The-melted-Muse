import tailwindcss from '@tailwindcss/vite';

import type { StorybookConfig } from '@storybook/react-vite';

/**
 * Storybook for the §5.4 component library (roadmap E1).
 *
 * E1's wording is "the thirteen components in §5.4 WITH EVERY LISTED STATE, in
 * Storybook" — the states are the deliverable, not the components alone. A state
 * nobody can look at is a state nobody has reviewed, and §32 layers visual
 * regression on top of exactly these stories.
 *
 * Vite rather than the Next builder, deliberately: this package must stay usable
 * by the Medusa admin as well as the storefront, and a Storybook that only boots
 * inside Next would quietly make the library Next-only.
 *
 * @see docs/architecture/component-library.md — the §5.4 states, transcribed
 * @see TECHNICAL_ARCHITECTURE.md §3.1
 */
const config: StorybookConfig = {
  stories: ['../src/**/*.stories.tsx'],
  addons: [],
  framework: {
    name: '@storybook/react-vite',
    options: {},
  },
  viteFinal: (viteConfig) => {
    /*
      Tailwind v4 is a Vite plugin here rather than a PostCSS one. The theme
      itself is not configured in this file — `preview.css` imports the generated
      artefacts from @tmm/design-tokens, so Storybook renders against the same
      tokens the storefront does. Any divergence would make visual regression
      test the wrong thing.
    */
    viteConfig.plugins = [...(viteConfig.plugins ?? []), tailwindcss()];
    return viteConfig;
  },
};

export default config;

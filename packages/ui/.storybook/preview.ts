import type { Preview } from '@storybook/react-vite';

/*
  Order matters. The token custom properties must be declared before the
  generated `@theme` block references them with var(). Imported as a FILE via the
  bundler's JavaScript resolution rather than a CSS `@import` of a bare package
  specifier — the latter does not honour the package `exports` map and fails with
  an opaque resolver error.
*/
import '@tmm/design-tokens/globals.css';
import './preview.css';

/**
 * Global Storybook configuration.
 *
 * @see docs/architecture/component-library.md
 */
const preview: Preview = {
  parameters: {
    /*
      Controls are inferred from the prop types rather than configured per story,
      so a new prop appears in Storybook without anyone remembering to add it.
    */
    controls: { expanded: true },
    /*
      The cream page, not Storybook's default white. Every §5.5 contrast ratio in
      this system is measured against `surface.page`; reviewing a component on
      white would be reviewing it against a background it never appears on.
    */
    backgrounds: { disable: true },
    layout: 'centered',
  },
};

export default preview;

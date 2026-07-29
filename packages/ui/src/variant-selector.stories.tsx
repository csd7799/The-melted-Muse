import { useState } from 'react';

import type { Meta, StoryObj } from '@storybook/react-vite';

import { VariantSelector, type VariantOptionInput } from './variant-selector.tsx';

/**
 * §5.4: "Swatches for colour, pills for size/scent. Unavailable combinations
 * disabled with an explanation, never silently hidden."
 *
 * The unavailable stories are the ones that matter. Hiding an unavailable
 * variant is the easy implementation and the wrong one — a customer who came for
 * lavender and cannot find it concludes we do not sell it and leaves.
 */
const SCENTS: readonly VariantOptionInput[] = [
  { value: 'sandalwood', label: 'Sandalwood', available: true },
  { value: 'lavender', label: 'Lavender', available: true },
  {
    value: 'rose',
    label: 'Rose',
    available: false,
    unavailableReason: 'Out of stock — back in about a week',
  },
];

/*
  Named CSS colours rather than hex, and not for style reasons: the §5.1 gate and
  `no-authored-values.test.ts` scan every `.tsx` in this package, stories
  included. Sample product data must therefore avoid hex the same way component
  code does — which is a fair constraint, since a fixture is not a licence to
  write a colour the design system has not approved.
*/
const COLOURS: readonly VariantOptionInput[] = [
  { value: 'cream', label: 'Cream', colour: 'antiquewhite', available: true },
  { value: 'terracotta', label: 'Terracotta', colour: 'peru', available: true },
  {
    value: 'charcoal',
    label: 'Charcoal',
    colour: 'dimgray',
    available: false,
    unavailableReason: 'Not made in this size',
  },
];

const meta = {
  title: '§5.4/Variant selector',
  component: VariantSelector,
  /* Defaults at the meta level so the render-only stories below need no args of
     their own — each mounts its own controlled `Demo` instead. */
  args: {
    label: 'Scent',
    options: SCENTS,
    value: 'sandalwood',
    onChange: () => undefined,
  },
} satisfies Meta<typeof VariantSelector>;

export default meta;

type Story = StoryObj<typeof meta>;

/** Controlled, like the real thing — selection has to be visible to review it. */
function Demo({
  options,
  label,
  presentation,
}: {
  readonly options: readonly VariantOptionInput[];
  readonly label: string;
  readonly presentation: 'pill' | 'swatch';
}) {
  const [value, setValue] = useState(options[0]?.value ?? '');
  return (
    <VariantSelector
      label={label}
      options={options}
      value={value}
      onChange={setValue}
      presentation={presentation}
    />
  );
}

export const Pills: Story = {
  render: () => <Demo label="Scent" options={SCENTS} presentation="pill" />,
};

/**
 * The swatch colours here are PRODUCT DATA, not design tokens — a candle's wax
 * colour arrives from the catalogue and cannot live in `tokens.ts` any more than
 * a photograph could. §5.1 governs design values; this is content.
 *
 * Every swatch still carries its name as its accessible label, because a control
 * whose entire visual is a colour is the sharpest case of §5.5's rule.
 */
export const Swatches: Story = {
  render: () => <Demo label="Colour" options={COLOURS} presentation="swatch" />,
};

/**
 * The state §5.4 is most specific about. The reason is rendered visibly beneath
 * the option — not as a tooltip, which is invisible on touch, and §19 says touch
 * is where most of this traffic is.
 */
export const UnavailableWithExplanation: Story = {
  render: () => (
    <div className="flex flex-col gap-8">
      <Demo label="Scent" options={SCENTS} presentation="pill" />
      <Demo label="Colour" options={COLOURS} presentation="swatch" />
    </div>
  ),
};

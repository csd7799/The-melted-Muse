import type { Meta, StoryObj } from '@storybook/react-vite';

import { Price } from './price.tsx';

/**
 * §5.4: "Current price, strikethrough compare-at, per-unit hint for bundles,
 * tax-inclusive note."
 *
 * All four below. Prices are held in paise and formatted here — a float rupee
 * amount is how a cart total ends up a hundredth of a rupee out.
 */
const meta = {
  title: '§5.4/Price display',
  component: Price,
  args: { amountMinor: 149_000 },
} satisfies Meta<typeof Price>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/**
 * §6.1 forbids manufactured urgency and fake scarcity — a `compareAtMinor` equal
 * to the current price would be exactly that, so it is never passed to force a
 * strikethrough.
 */
export const OnSale: Story = {
  args: { amountMinor: 119_000, compareAtMinor: 149_000 },
};

/** The per-unit hint a bundle needs (§21.3). */
export const Bundle: Story = {
  args: { amountMinor: 499_000, perUnitLabel: 'per candle' },
};

export const WithTaxNote: Story = {
  args: { taxNote: 'Inclusive of all taxes' },
};

export const Sizes: Story = {
  render: (args) => (
    <div className="flex items-baseline gap-6">
      <Price {...args} size="sm" />
      <Price {...args} size="md" />
      <Price {...args} size="lg" />
    </div>
  ),
};

/** Everything at once — the product-page presentation. */
export const FullyLoaded: Story = {
  args: {
    amountMinor: 419_000,
    compareAtMinor: 499_000,
    perUnitLabel: 'per candle',
    taxNote: 'Inclusive of all taxes',
    size: 'lg',
  },
};

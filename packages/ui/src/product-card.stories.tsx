import type { Meta, StoryObj } from '@storybook/react-vite';

import { Badge } from './badge.tsx';
import { ProductCard } from './product-card.tsx';

/**
 * §5.4: "Image (with hover swap to lifestyle shot), name, price, scent/variant
 * hint, badge slot. States: default, hover, out of stock, made-to-order, on sale."
 *
 * All five states have a story. `hover` is a browser state and cannot be faked
 * as a static story without testing a lookalike, so `HoverSwap` sets up the two
 * images and is reviewed by hovering — and by tabbing, since the swap must also
 * happen on keyboard focus or it is invisible to anyone not using a mouse.
 */
const meta = {
  title: '§5.4/Product card',
  component: ProductCard,
  args: {
    name: 'Sandalwood & Amber',
    href: '#',
    amountMinor: 149_000,
    variantHint: 'Sandalwood & Amber · 40h burn',
  },
  parameters: { layout: 'centered' },
} satisfies Meta<typeof ProductCard>;

export default meta;

type Story = StoryObj<typeof meta>;

/** A placeholder packshot. Real cards receive a `next/image` element. */
function Packshot({ label }: { readonly label: string }) {
  return (
    <span className="flex h-full w-full items-center justify-center bg-border-subtle font-body text-body-sm text-text-muted">
      {label}
    </span>
  );
}

export const Default: Story = {
  args: { image: <Packshot label="Packshot" /> },
};

/**
 * §5.6: "A product without a lifestyle shot must still render correctly rather
 * than collapsing the card." Photography is risk R12 — the catalogue has to
 * survive its absence, so this is a state worth looking at deliberately.
 */
export const NoImage: Story = {};

/** Hover AND keyboard focus swap to the lifestyle shot. Review by tabbing too. */
export const HoverSwap: Story = {
  args: {
    image: <Packshot label="Packshot" />,
    lifestyleImage: <Packshot label="Lifestyle" />,
  },
};

/**
 * The sale state is derived from `compareAtMinor`, never passed as a flag — so
 * the strikethrough and the badge cannot disagree about whether this is a sale.
 */
export const OnSale: Story = {
  args: {
    image: <Packshot label="Packshot" />,
    amountMinor: 119_000,
    compareAtMinor: 149_000,
  },
};

/**
 * §5.5: "Sale, low stock, and out of stock must each carry a label or icon as
 * well as a colour." The badge is derived from `availability` for exactly that
 * reason — it cannot be forgotten.
 */
export const OutOfStock: Story = {
  args: { image: <Packshot label="Packshot" />, availability: 'outOfStock' },
};

export const MadeToOrder: Story = {
  args: { image: <Packshot label="Packshot" />, availability: 'madeToOrder' },
};

export const LowStock: Story = {
  args: { image: <Packshot label="Packshot" />, availability: 'lowStock' },
};

/** Editorial badges (§21.2) sit alongside the derived availability badge. */
export const WithEditorialBadges: Story = {
  args: {
    image: <Packshot label="Packshot" />,
    badges: (
      <>
        <Badge tone="neutral">Bestseller</Badge>
        <Badge tone="personalisable">Personalisable</Badge>
      </>
    ),
  },
};

/** Every state at once — the view for spotting inconsistency across a grid. */
export const Grid: Story = {
  parameters: { layout: 'padded' },
  render: (args) => (
    <div className="grid grid-cols-2 gap-6 lg:grid-cols-4">
      <ProductCard {...args} image={<Packshot label="Packshot" />} />
      <ProductCard
        {...args}
        image={<Packshot label="Packshot" />}
        amountMinor={119_000}
        compareAtMinor={149_000}
      />
      <ProductCard {...args} image={<Packshot label="Packshot" />} availability="lowStock" />
      <ProductCard {...args} image={<Packshot label="Packshot" />} availability="outOfStock" />
    </div>
  ),
};

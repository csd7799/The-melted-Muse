import type { Meta, StoryObj } from '@storybook/react-vite';

import { Badge } from './badge.tsx';

/**
 * §5.4: "Bestseller, New, Personalisable, Bundle, Sale, Low stock, Made to order."
 *
 * All seven appear below. §5.5's hardest rule lives here — "never signal with
 * colour alone" — which is why every badge has a required text label and there
 * is no icon-only variant to render.
 */
const meta = {
  title: '§5.4/Badge',
  component: Badge,
  args: { children: 'Bestseller' },
} satisfies Meta<typeof Badge>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Bestseller: Story = { args: { tone: 'neutral', children: 'Bestseller' } };
export const New: Story = { args: { tone: 'neutral', children: 'New' } };
export const Personalisable: Story = {
  args: { tone: 'personalisable', children: 'Personalisable' },
};
export const Bundle: Story = { args: { tone: 'neutral', children: 'Bundle' } };
export const Sale: Story = { args: { tone: 'sale', children: 'Sale' } };
export const LowStock: Story = { args: { tone: 'lowStock', children: 'Low stock' } };
export const MadeToOrder: Story = { args: { tone: 'madeToOrder', children: 'Made to order' } };
export const InStock: Story = { args: { tone: 'inStock', children: 'In stock' } };
export const OutOfStock: Story = { args: { tone: 'outOfStock', children: 'Out of stock' } };

/**
 * All seven §5.4 tags together.
 *
 * The review question this story exists to answer: read it in greyscale. Every
 * badge must still be distinguishable, because the label carries the meaning and
 * the colour only reinforces it (§5.5).
 */
export const AllTags: Story = {
  render: () => (
    <div className="flex flex-wrap items-center gap-2">
      <Badge tone="neutral">Bestseller</Badge>
      <Badge tone="neutral">New</Badge>
      <Badge tone="personalisable">Personalisable</Badge>
      <Badge tone="neutral">Bundle</Badge>
      <Badge tone="sale">Sale</Badge>
      <Badge tone="lowStock">Low stock</Badge>
      <Badge tone="madeToOrder">Made to order</Badge>
    </div>
  ),
};

/** An optional decorative glyph. Always beside a label, never instead of one. */
export const WithIcon: Story = {
  args: { tone: 'sale', children: 'Sale', icon: '%' },
};

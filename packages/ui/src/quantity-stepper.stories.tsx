import { useState } from 'react';

import type { Meta, StoryObj } from '@storybook/react-vite';

import { QuantityStepper } from './quantity-stepper.tsx';

/**
 * §5.4: "Minimum 44×44px touch targets; respects stock limits and per-order
 * maximums."
 *
 * The limit stories are the point. Type 99 into any of them: the field clamps
 * AND the reason is announced politely, because a silent correction is a §33.2
 * failure — the customer watches the number change under them with no
 * explanation.
 */
const meta = {
  title: '§5.4/Quantity stepper',
  component: QuantityStepper,
  /* The stories below mount their own controlled `Demo`; these satisfy the
     required props at the meta level so each story needs no args. */
  args: { value: 1, onChange: () => undefined },
} satisfies Meta<typeof QuantityStepper>;

export default meta;

type Story = StoryObj<typeof meta>;

function Demo(props: { readonly stock?: number; readonly perOrderMax?: number; readonly min?: number }) {
  const [value, setValue] = useState(1);
  return <QuantityStepper value={value} onChange={setValue} label="Quantity" {...props} />;
}

export const Default: Story = { render: () => <Demo /> };

/** Stops at four, and says "Only 4 items left in stock". */
export const StockLimited: Story = { render: () => <Demo stock={4} /> };

/**
 * A per-order cap is a different fact from stock — a made-to-order candle can be
 * capped by production capacity while stock is irrelevant — so it gets its own
 * message.
 */
export const PerOrderLimited: Story = { render: () => <Demo perOrderMax={10} /> };

/**
 * When both bind at the same number, stock is reported: "Only 4 left" tells the
 * customer the constraint may lift, where a per-order cap will not.
 */
export const BothLimitsAtOnce: Story = { render: () => <Demo stock={4} perOrderMax={4} /> };

/** A raised floor — a bundle sold in sixes. */
export const RaisedMinimum: Story = { render: () => <Demo min={6} /> };

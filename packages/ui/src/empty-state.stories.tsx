import type { Meta, StoryObj } from '@storybook/react-vite';

import { Button } from './button.tsx';
import { EmptyState } from './empty-state.tsx';

/**
 * §5.4: "Empty cart, empty wishlist, no search results — each with a route back
 * into the catalogue."
 *
 * All three below. The route back is a required prop, so there is no story
 * showing this component without one — a dead end is not a state this component
 * can express.
 */
const meta = {
  title: '§5.4/Empty state',
  component: EmptyState,
  parameters: { layout: 'padded' },
} satisfies Meta<typeof EmptyState>;

export default meta;

type Story = StoryObj<typeof meta>;

export const EmptyCart: Story = {
  args: {
    title: 'Your cart is empty',
    description: 'Nothing here yet — our hand-poured candles are a good place to start.',
    action: <Button variant="primary">Browse candles</Button>,
    secondaryAction: <Button variant="text">View gift hampers</Button>,
  },
};

export const EmptyWishlist: Story = {
  args: {
    title: 'Nothing saved yet',
    description: 'Tap the heart on anything you like and it will wait for you here.',
    action: <Button variant="primary">Browse the catalogue</Button>,
  },
};

/**
 * The title states a fact rather than apologising — "No results for
 * 'lavendar'", never "Oops!". §33.2's principle, that a message says what
 * happened and what to do next, applies here as much as to a form error.
 */
export const NoSearchResults: Story = {
  args: {
    title: 'No results for “lavendar”',
    description: 'Check the spelling, or browse by scent instead.',
    action: <Button variant="primary">Browse by scent</Button>,
    secondaryAction: <Button variant="text">Clear search</Button>,
  },
};

/** Used as a whole page rather than inside one — the heading becomes the h1. */
export const AsPageContent: Story = {
  args: {
    headingLevel: 1,
    title: 'This collection is empty',
    description: 'It will fill up shortly.',
    action: <Button variant="primary">Back to all products</Button>,
  },
};

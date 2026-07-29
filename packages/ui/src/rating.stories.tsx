import type { Meta, StoryObj } from '@storybook/react-vite';

import { Rating, RatingEmpty } from './rating.tsx';

/**
 * §5.4: "Stars, count, and distribution bar. Links to reviews section."
 *
 * The count is a required prop, not a nicety: 4.8 from five reviews and 4.8 from
 * eight hundred are different facts, and presenting them identically is the
 * oldest misleading pattern in ecommerce.
 */
const meta = {
  title: '§5.4/Rating display',
  component: Rating,
  args: { value: 4.6, count: 128 },
} satisfies Meta<typeof Rating>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** §5.4's "links to reviews section". */
export const LinkedToReviews: Story = {
  args: { href: '#reviews' },
};

/**
 * The distribution, because a mean hides shape: 4.0 from uniformly good reviews
 * and 4.0 from a mix of fives and ones are different products.
 *
 * Rendered as a table — it IS tabular data, and the semantics give a screen
 * reader row-by-row navigation instead of a run-on sentence.
 */
export const WithDistribution: Story = {
  parameters: { layout: 'padded' },
  args: {
    value: 4.0,
    count: 100,
    distribution: [8, 4, 10, 28, 50],
    href: '#reviews',
  },
};

/** Half-star rounding, and the numeral that carries the real precision. */
export const HalfStar: Story = {
  args: { value: 3.5, count: 12 },
};

/** Singular wording — "1 review", never "1 reviews". */
export const SingleReview: Story = {
  args: { value: 5, count: 1 },
};

/**
 * No reviews yet says so, rather than drawing five hollow stars — which read as
 * a zero score, which is a different and worse claim than "we do not know yet".
 */
export const NoReviews: Story = {
  render: () => <RatingEmpty />,
};

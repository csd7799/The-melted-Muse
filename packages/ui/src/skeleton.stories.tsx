import type { Meta, StoryObj } from '@storybook/react-vite';

import { Skeleton, SkeletonGroup } from './skeleton.tsx';

/**
 * §5.4: "Matches the final layout dimensions exactly, to avoid layout shift
 * (see §29)."
 *
 * `ProductCardSkeleton` is the story that matters: put it beside a real product
 * card in the canvas and the two must occupy the same box. A skeleton that is
 * only approximately right causes the CLS event it exists to prevent, and §29.1
 * measures that.
 */
const meta = {
  title: '§5.4/Skeleton loader',
  component: Skeleton,
  parameters: { layout: 'padded' },
} satisfies Meta<typeof Skeleton>;

export default meta;

type Story = StoryObj<typeof meta>;

/** Each of §5.6's five fixed image ratios. */
export const ImageSlots: Story = {
  render: () => (
    <div className="grid w-full max-w-4xl grid-cols-2 gap-4 lg:grid-cols-3">
      <Skeleton aspect="productCard" />
      <Skeleton aspect="galleryPrimary" />
      <Skeleton aspect="gallerySecondary" />
      <Skeleton aspect="collectionBanner" />
      <Skeleton aspect="editorialHero" />
    </div>
  ),
};

/**
 * Text placeholders take a §5.2 TYPE STEP, not a height — the step is applied to
 * the box itself, so its line box is exactly the height the real text will
 * occupy, leading included.
 */
export const TextSteps: Story = {
  render: () => (
    <div className="flex w-full max-w-xl flex-col gap-3">
      <Skeleton text="displayXl" />
      <Skeleton text="headingMd" />
      <Skeleton text="bodyLg" />
      <Skeleton text="bodyMd" />
      <Skeleton text="bodySm" />
    </div>
  ),
};

/**
 * The composition a catalogue grid actually renders.
 *
 * One announcement for the whole group, not one per box: nine placeholders
 * announcing themselves individually is how a loading state becomes noise.
 */
export const ProductCardSkeleton: Story = {
  render: () => (
    <SkeletonGroup label="products" class="grid w-full max-w-4xl grid-cols-2 gap-6 lg:grid-cols-4">
      {[0, 1, 2, 3].map((index) => (
        <div key={index} className="flex flex-col gap-2">
          <Skeleton aspect="productCard" />
          <Skeleton text="headingSm" />
          <Skeleton text="bodySm" />
        </div>
      ))}
    </SkeletonGroup>
  ),
};

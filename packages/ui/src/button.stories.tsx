import type { Meta, StoryObj } from '@storybook/react-vite';

import { Button } from './button.tsx';

/**
 * §5.4: "Primary (amber fill, espresso text), secondary (outline), text/link,
 * destructive. States: default, hover, focus-visible, loading, disabled."
 *
 * Every one of those states has a story below, because E1's deliverable is the
 * states rather than the component. `hover` and `focus-visible` are the two that
 * cannot be captured as a static story — they are browser states — so they are
 * exercised through the interaction note on `AllVariants` rather than faked with
 * a class, which would test a lookalike instead of the real thing.
 */
const meta = {
  title: '§5.4/Button',
  component: Button,
  args: {
    children: 'Add to cart',
  },
} satisfies Meta<typeof Button>;

export default meta;

type Story = StoryObj<typeof meta>;

/**
 * NOT the pairing §5.4 names. "Amber fill, espresso text" measures 4.08:1 —
 * below the 4.5:1 floor for a normal-size label — so the primary button is
 * `amberDeep` filled with `onAmberDeep` (4.79:1). See `contrast.test.ts`.
 */
export const Primary: Story = {
  args: { variant: 'primary' },
};

export const Secondary: Story = {
  args: { variant: 'secondary', children: 'Continue shopping' },
};

export const TextLink: Story = {
  args: { variant: 'text', children: 'Size guide' },
};

export const Destructive: Story = {
  args: { variant: 'destructive', children: 'Remove from cart' },
};

/**
 * Loading is `aria-busy` + `aria-disabled`, never the `disabled` attribute — a
 * genuinely disabled button leaves the tab order, so a screen-reader user who
 * had focused it before submitting loses their place and hears no explanation.
 */
export const Loading: Story = {
  args: { loading: true },
};

export const Disabled: Story = {
  args: { disabled: true },
};

/** Size changes padding and type step, never the 44×44 minimum target (C4). */
export const Sizes: Story = {
  render: (args) => (
    <div className="flex items-center gap-3">
      <Button {...args} size="sm">
        Small
      </Button>
      <Button {...args} size="md">
        Medium
      </Button>
      <Button {...args} size="lg">
        Large
      </Button>
    </div>
  ),
};

/**
 * All four variants together — the view for checking that hover and
 * focus-visible behave, by hovering and tabbing through them.
 */
export const AllVariants: Story = {
  render: (args) => (
    <div className="flex flex-wrap items-center gap-3">
      <Button {...args} variant="primary">
        Add to cart
      </Button>
      <Button {...args} variant="secondary">
        Continue shopping
      </Button>
      <Button {...args} variant="text">
        Size guide
      </Button>
      <Button {...args} variant="destructive">
        Remove
      </Button>
    </div>
  ),
};

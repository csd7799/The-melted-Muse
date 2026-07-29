import type { Meta, StoryObj } from '@storybook/react-vite';

import { Accordion } from './accordion.tsx';

/**
 * §5.4: "FAQ, product details, care instructions, shipping. One shared
 * implementation."
 *
 * One component, four uses — that is the requirement, so the stories below are
 * the same component with different content rather than four variants.
 *
 * Review with the keyboard: Tab reaches each header, Space and Enter toggle,
 * Home and End jump to the first and last. Radix supplies all of it; a
 * hand-rolled accordion typically supplies none of it.
 */
const meta = {
  title: '§5.4/Accordion',
  component: Accordion,
  parameters: { layout: 'padded' },
} satisfies Meta<typeof Accordion>;

export default meta;

type Story = StoryObj<typeof meta>;

export const ProductDetails: Story = {
  args: {
    items: [
      {
        value: 'details',
        title: 'Product details',
        content: 'Soy wax, cotton wick, 200g. Hand-poured in small batches in Pune.',
      },
      {
        value: 'care',
        title: 'Care instructions',
        content: 'Trim the wick to 5mm before each burn. First burn: two hours.',
      },
      {
        value: 'shipping',
        title: 'Shipping & returns',
        content: 'Dispatched in 2–3 working days. Personalised items cannot be returned.',
      },
    ],
  },
};

/**
 * Defaults to `multiple`. An FAQ where opening one answer closes the last is
 * hostile when someone is comparing two of them, and §25.4 expects the FAQ to
 * carry real traffic.
 */
export const Faq: Story = {
  args: {
    items: [
      { value: 'q1', title: 'How long does personalisation take?', content: 'Two to three days.' },
      { value: 'q2', title: 'Can I change my design after ordering?', content: 'Until you approve the proof.' },
      { value: 'q3', title: 'Do you deliver across India?', content: 'Yes, to every serviceable pincode.' },
    ],
    defaultOpen: ['q1'],
  },
};

/** One panel at a time, and collapsible — used where space is tight. */
export const SinglePanel: Story = {
  args: {
    type: 'single',
    items: [
      { value: 'a', title: 'Ingredients', content: 'Soy wax, fragrance oil, cotton wick.' },
      { value: 'b', title: 'Dimensions', content: '8cm × 9cm, 200g.' },
    ],
  },
};

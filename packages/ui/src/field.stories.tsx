import type { Meta, StoryObj } from '@storybook/react-vite';

import { Field } from './field.tsx';

/**
 * §5.4: "Label above, helper text, inline validation, error message tied to the
 * input for screen readers."
 *
 * That last clause means `aria-describedby`, not proximity. An error rendered
 * next to an input but not associated with it is invisible to a screen-reader
 * user, who hears the label and the value and nothing about why the form will
 * not submit.
 *
 * The label is never a placeholder. A placeholder disappears the moment someone
 * types, taking the only description of the field with it.
 */
const meta = {
  title: '§5.4/Form field',
  component: Field,
  args: { id: 'pincode', label: 'Delivery pincode' },
} satisfies Meta<typeof Field>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const WithHelper: Story = {
  args: { helper: 'We use this to estimate your delivery date.' },
};

export const Required: Story = {
  args: { required: true, helper: 'We use this to estimate your delivery date.' },
};

/**
 * §33.2 — state the problem AND the remedy. "Enter a 6-digit pincode" tells the
 * customer what to do; "Invalid pincode" tells them only that they failed.
 *
 * The error's presence is what puts the field in the error state; there is no
 * separate `invalid` flag to fall out of sync with the message.
 */
export const WithError: Story = {
  args: { error: 'Enter a 6-digit pincode.', defaultValue: '4110' },
};

export const Disabled: Story = {
  args: { disabled: true, defaultValue: '411001' },
};

/** A form's worth, for checking vertical rhythm and label alignment together. */
export const InAForm: Story = {
  parameters: { layout: 'padded' },
  render: () => (
    <form className="flex w-full max-w-md flex-col gap-4">
      <Field id="name" label="Full name" required />
      <Field id="email" label="Email" type="email" helper="For your order confirmation." />
      <Field id="pin" label="Delivery pincode" error="Enter a 6-digit pincode." defaultValue="4110" />
    </form>
  ),
};

/**
 * The Melted Muse — class composition
 *
 * The one utility every component in this package shares. Deliberately tiny and
 * dependency-free: `clsx` and `classnames` both solve a problem this codebase
 * does not have, and §29.2's budgets are not spent on a function that is eight
 * lines long.
 */

/** A class value: a string, or something falsy to be dropped. */
export type ClassValue = string | false | null | undefined;

/**
 * Join class values, dropping anything falsy.
 *
 * @example cx('rounded-md', isLoading && 'opacity-70') // "rounded-md opacity-70"
 */
export function cx(...values: readonly ClassValue[]): string {
  return values.filter((value): value is string => Boolean(value)).join(' ');
}

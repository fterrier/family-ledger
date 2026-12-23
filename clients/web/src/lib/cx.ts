/** Class names joined, skipping the missing (an unused CSS module class)
 * and the false (a condition that does not hold). */
export const cx = (...names: (string | false | null | undefined)[]): string =>
  names.filter(Boolean).join(" ");

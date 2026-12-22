// Fitting enlarged text (spec §10). `@narrow` is the width of the page's column
// or of a dialog measured in letters, so it is met by large text and by a small
// window alike, and by no phone 320px wide or more with ordinary text
// (`--container-narrow` in src/styles.css).

const WRAP = "h-auto max-w-full whitespace-normal py-1 @max-narrow:px-3";
/** For a `size="xl"` button whose words may not fit on one line: it grows, where the design system's would let them spill over its edge. */
export const WRAP_XL = `min-h-12 ${WRAP}`;
/** The same for a `size="lg"` button at its 44px height. */
export const WRAP_LG = `min-h-11 ${WRAP}`;

/** For a segmented `ToggleGroup` with 44px choices: a column of them when they can't share a row. */
export const STACK_CHOICES =
  "@max-narrow:w-full @max-narrow:flex-col @max-narrow:[&>*]:-mt-px @max-narrow:[&>*]:ml-0 @max-narrow:[&>*]:flex-none @max-narrow:[&>*]:rounded-none @max-narrow:[&>*:first-child]:rounded-t-md @max-narrow:[&>*:last-child]:rounded-b-md";

import { type RefObject, useEffect, useRef } from "react";

/** The heading of the first page drawn since Tally loaded. */
let firstPage: RefObject<HTMLHeadingElement | null> | undefined;

/** "Coles · Tally". A title that says Tally already stands as it is. */
export function documentTitle(title: string): string {
  if (title === "") return "Tally";
  return /\bTally\b/.test(title) ? title : `${title} · Tally`;
}

/**
 * How a move between pages is told to a screen reader, which hears nothing when
 * only the address changes: the document's title follows the page's, and focus
 * goes to the page's `h1`. Put the returned ref on it, with `tabIndex={-1}`.
 *
 * Focus is left alone on the first page, which the browser announces itself,
 * and wherever something on the new page has already taken it: this effect runs
 * after its children's, such as Settings › Wallets' (`#wallets`).
 */
export function usePageHeading(title: string): RefObject<HTMLHeadingElement | null> {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    document.title = documentTitle(title);
  }, [title]);
  useEffect(() => {
    firstPage ??= heading;
    if (firstPage === heading) return;
    // The control that led here has gone with its page, which leaves focus on the body.
    if (document.activeElement !== null && document.activeElement !== document.body) return;
    heading.current?.focus({ preventScroll: true });
  }, []);
  return heading;
}

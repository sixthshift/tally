import { Body } from "@sixthshift/design-system/body";
import { Heading } from "@sixthshift/design-system/heading";
import type { ReactNode } from "react";

export type EmptyStateProps = {
  /** A decorative icon, such as `<GiftIcon />`. */
  icon?: ReactNode;
  /** An `h2`, under the page title in the top bar. */
  title: string;
  body?: ReactNode;
  /** The one thing to do next, usually a brand `Button`, such as "Add your first card". */
  action?: ReactNode;
};

/**
 * What a page shows when it has nothing yet. Not a card: an empty state is
 * chrome rather than data, so it sits on the page's base surface. The icon is
 * in a quiet neutral disc so the action stays the only colour on the screen.
 */
export function EmptyState({ icon, title, body, action }: EmptyStateProps) {
  return (
    <section className="flex flex-col items-center gap-3 px-6 py-12 text-center">
      {icon !== undefined && (
        <div className="mb-1 flex size-14 items-center justify-center rounded-full border border-border-subtle bg-bg-normal text-fg-subtle">{icon}</div>
      )}
      <Heading as="h2" className="text-xl">
        {title}
      </Heading>
      {body !== undefined && <Body className="max-w-xs text-balance text-fg-subtle">{body}</Body>}
      {action !== undefined && <div className="mt-3">{action}</div>}
    </section>
  );
}

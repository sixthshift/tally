import { cn } from "@sixthshift/design-system/utils";
import type { ReactNode } from "react";

/** Three cards fanned out: the picture for an empty wallet, and on the signed-out pages. Decorative. */
export function FannedCards({ className, onTone = false }: { className?: string; onTone?: boolean }) {
  const card = "card-tone card-ribbon absolute inset-x-4 top-5 h-26 rounded-lg shadow-lg";
  return (
    <div aria-hidden="true" className={cn("relative h-36 w-52", className)}>
      <div data-tone="3" className={cn(card, "-rotate-[16deg] origin-bottom-left")} />
      <div data-tone={onTone ? "1" : "2"} className={cn(card, "-rotate-[6deg] origin-bottom-left")} />
      <div data-tone="0" className={cn(card, "rotate-[4deg] origin-bottom-left")} />
    </div>
  );
}

export type EmptyStateProps = {
  /** A decorative icon, such as `<OfflineIcon />`. */
  icon?: ReactNode;
  /** The fanned cards in the icon's place, where what's missing is cards. */
  cards?: boolean;
  /** An `h2`, under the page title in the top bar. */
  title: string;
  body?: ReactNode;
  /** The one thing to do next, usually a brand `Button`, such as "Add your first card". */
  action?: ReactNode;
};

/** What a page shows when it has nothing yet: chrome rather than data, so it sits on the page itself. */
export function EmptyState({ icon, cards = false, title, body, action }: EmptyStateProps) {
  return (
    <section className="flex flex-col items-center gap-2 px-4 py-12 text-center">
      {cards && <FannedCards className="mb-6" />}
      {icon !== undefined && (
        <div className="mb-2 flex size-14 items-center justify-center rounded-full bg-bg-brand-subtle text-fg-on-brand-subtle">{icon}</div>
      )}
      <h2 className="font-bold text-2xl tracking-tight">{title}</h2>
      {body !== undefined && <p className="max-w-xs text-balance text-fg-subtle">{body}</p>}
      {action !== undefined && <div className="mt-4">{action}</div>}
    </section>
  );
}

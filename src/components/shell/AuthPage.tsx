import { Spinner } from "@sixthshift/design-system/spinner";
import type { ReactNode } from "react";
import { SignOutNotice } from "../auth/SignOutNotice";
import { FannedCards } from "./EmptyState";
import { usePageHeading } from "./usePageHeading";

/**
 * The frame of the signed-out pages (/setup, /invite, /link, /signin): no tabs,
 * since there is nowhere to go yet. A wallet's worth of cards at the top, then the page's
 * `h1` (and the document's title, so never a name from an invite), a line saying what
 * happens here, and the step itself, in the lower half of a phone, where a thumb is.
 */
export function AuthPage({ title, lead, children, foot }: { title: string; lead?: ReactNode; children: ReactNode; foot?: ReactNode }) {
  const heading = usePageHeading(title);
  return (
    <div className="flex min-h-dvh flex-col bg-bg-subtle text-fg-normal lg:grid lg:grid-cols-2">
      <div data-tone="2" className="card-tone flex flex-col items-center overflow-hidden px-4 pt-[max(2rem,env(safe-area-inset-top))] pb-10 lg:justify-center">
        <p className="font-bold text-xl tracking-tight lg:text-4xl">Tally</p>
        <FannedCards onTone className="mt-5 lg:mt-16 lg:mb-10 lg:scale-150" />
      </div>
      <main className="-mt-6 mx-auto flex w-full max-w-md flex-1 flex-col gap-6 rounded-t-xl bg-bg-subtle px-5 pt-8 lg:mt-0 lg:justify-center pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <div className="flex flex-col gap-2">
          <h1 ref={heading} tabIndex={-1} className="text-balance font-bold text-3xl tracking-tight outline-hidden">
            {title}
          </h1>
          {lead !== undefined && <p className="wrap-anywhere text-fg-subtle">{lead}</p>}
        </div>
        <SignOutNotice />
        {/* Every button here is full width, so less side padding shows only as room for enlarged words, which may then wrap. */}
        <div className="flex flex-col gap-4 [&_.btn]:h-auto [&_.btn]:min-h-12 [&_.btn]:whitespace-normal [&_.btn]:px-3">{children}</div>
        {foot !== undefined && <div className="mt-auto pt-4 text-center text-fg-subtle text-sm lg:mt-0 lg:text-left">{foot}</div>}
      </main>
    </div>
  );
}

/** While the session check is out: a quiet spinner in the card's place. */
export function AuthPending() {
  return (
    <div role="status" className="flex min-h-20 items-center justify-center text-fg-subtle">
      <Spinner />
      <span className="sr-only">Checking whether you're signed in</span>
    </div>
  );
}

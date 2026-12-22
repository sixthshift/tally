import { Card } from "@sixthshift/design-system/card";
import { Spinner } from "@sixthshift/design-system/spinner";
import type { ReactNode } from "react";
import { SignOutNotice } from "../auth/SignOutNotice";
import { GiftIcon } from "../ui/icons";
import { usePageHeading } from "./usePageHeading";

/**
 * The frame of the signed-out pages (/setup, /invite, /link, /signin): no
 * bottom bar, since there is nowhere to go yet; the Tally mark, the page's
 * `h1` (and the document's title, so never a name from an invite) and a line saying what happens here, then one card holding the step.
 * The step's button sits in the lower half of a phone, where a thumb is.
 */
export function AuthPage({ title, lead, children, foot }: { title: string; lead?: ReactNode; children: ReactNode; foot?: ReactNode }) {
  const heading = usePageHeading(title);
  return (
    <div className="flex min-h-dvh flex-col bg-bg-subtle px-4 pt-[max(2rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))] text-fg-normal">
      <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-6">
        <div className="flex flex-col items-center gap-4 text-center">
          <div className="flex size-14 items-center justify-center rounded-xl bg-bg-brand text-fg-on-brand shadow-sm">
            <GiftIcon size={28} />
          </div>
          <div className="flex flex-col gap-2">
            <p className="font-medium text-fg-subtle text-sm uppercase tracking-wide">Tally</p>
            <h1 ref={heading} tabIndex={-1} className="text-balance font-semibold text-2xl outline-hidden">
              {title}
            </h1>
            {lead !== undefined && <p className="wrap-anywhere text-balance text-fg-subtle">{lead}</p>}
          </div>
        </div>
        <SignOutNotice />
        {/* Every button here is full width, so less side padding shows only as room for enlarged words, which may then wrap. */}
        <Card variant="elevated" size="lg" className="flex flex-col gap-4 [&_.btn]:h-auto [&_.btn]:min-h-12 [&_.btn]:whitespace-normal [&_.btn]:px-3">
          {children}
        </Card>
        {foot !== undefined && <div className="text-center text-fg-subtle text-sm">{foot}</div>}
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

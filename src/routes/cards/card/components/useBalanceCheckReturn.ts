// The retailer-site balance check (docs/spec.md §3.4): tapping the link copies
// the card's number, so it can be pasted on the retailer's page, and coming
// back to Tally opens Check balance, ready for what the retailer said.
// Tally can't read the retailer's page itself (docs/intent.md), so this makes
// the person's round trip as short as it can be.
import { toast } from "@sixthshift/design-system/overlay";
import { useEffect, useRef } from "react";
import { copyText } from "../../../../client/cards";

/** How long after leaving a return still counts as coming back from the check. */
export const RETURN_WINDOW_MS = 10 * 60 * 1000;

export function useBalanceCheckReturn({
  number,
  merchant,
  canLog,
  onReturn,
}: {
  number: string | null;
  merchant: string;
  canLog: boolean;
  onReturn: () => void;
}) {
  const leftAt = useRef<number | null>(null);
  const latest = useRef({ canLog, onReturn });
  latest.current = { canLog, onReturn };

  useEffect(() => {
    const back = () => {
      if (document.visibilityState !== "visible" || leftAt.current === null) return;
      const away = Date.now() - leftAt.current;
      leftAt.current = null;
      if (away <= RETURN_WINDOW_MS && latest.current.canLog) latest.current.onReturn();
    };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, []);

  /** For the link's onClick: copy the number, and remember to ask on return. The link itself still opens. */
  return () => {
    leftAt.current = Date.now();
    if (number === null) return;
    // Started inside the tap, as clipboard writes must be; not awaited, so the link opens at once.
    void copyText(number).then((copied) => {
      if (copied) toast({ title: "Number copied", children: `Paste it on ${merchant}'s page.` });
    });
  };
}

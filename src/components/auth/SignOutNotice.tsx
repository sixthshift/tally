import { Message } from "@sixthshift/design-system/message";
import { useEffect, useState } from "react";
import { useSignOutOwed } from "../../client/auth";
import { useLocalCopy } from "../../client/data";

/** Long enough for a healthy server to confirm, so an ordinary sign-out shows nothing. */
const PATIENCE_MS = 1_000;

/** On every signed-out page: a sign-out the server hasn't confirmed yet (docs/spec.md §3.8). */
export function SignOutNotice() {
  const waiting = useSignOutOwed();
  const copy = useLocalCopy();
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => setShown(true), PATIENCE_MS);
    return () => {
      clearTimeout(timer);
      setShown(false);
    };
  }, [waiting]);
  if (!waiting || !shown) return null;
  return (
    <Message intent="warning" role="status">
      {copy.loaded && !copy.present && "Your cards are gone from this device. "}
      The sign-out will finish as soon as this device can reach Tally.
    </Message>
  );
}

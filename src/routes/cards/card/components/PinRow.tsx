import { Button } from "@sixthshift/design-system/button";
import type { WriteAccess } from "../../../../client/access";
import type { usePinReveal } from "../../../../client/cards";
import { Row } from "../../../../components/shell/Section";

// A narrower label than Row's, so a four-digit PIN and its button stay beside it
// on a 320px phone, and room for the countdown before there is one: a row that
// grew on reveal would shrink the barcode above it.
const ONE_LINE = "min-h-[4.375rem] [&>:first-child]:basis-20";

/**
 * Reveal PIN (spec §7.3): a passkey check, then the PIN for 30 seconds with a
 * countdown, then it's forgotten. Online only; offline, the button is off and
 * says why.
 *
 * It's drawn under the number on the card's page and on the full-screen
 * barcode. The page holds the one `pin` for both: two would mean two passkey
 * checks and two counts towards the limit.
 */
export function PinRow({ pin, access }: { pin: ReturnType<typeof usePinReveal>; access: WriteAccess }) {
  const { state, reveal, hide } = pin;
  if (state.phase === "shown") {
    return (
      <Row
        label="PIN"
        className={ONE_LINE}
        description={
          <span role="timer" aria-live="off">
            Hides in {state.secondsLeft} s
          </span>
        }
      >
        <output aria-label="PIN" className="font-mono font-semibold text-2xl tabular-nums tracking-[0.2em]">
          {state.pin}
        </output>
        <Button type="button" variant="outline" intent="neutral" size="lg" className="h-11 px-4" onClick={hide}>
          Hide
        </Button>
      </Row>
    );
  }
  const waiting = access.canChange ? undefined : access.signedOut ? access.changeReason : "Can't be shown offline. A PIN needs a connection.";
  return (
    <Row label="PIN" className={ONE_LINE} description={state.phase === "failed" ? <span className="text-fg-danger">{state.message}</span> : waiting}>
      <Button
        type="button"
        variant="outline"
        intent="neutral"
        size="lg"
        className="h-11 px-4"
        onClick={() => void reveal()}
        loading={state.phase === "asking"}
        disabled={!access.canChange || state.phase === "asking"}
      >
        Reveal PIN
      </Button>
    </Row>
  );
}

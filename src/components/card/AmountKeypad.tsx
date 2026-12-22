import { Button } from "@sixthshift/design-system/button";
import { cn } from "@sixthshift/design-system/utils";
import { type ReactNode, type RefObject, useEffect, useId, useRef, useState } from "react";
import { BackspaceIcon } from "../ui/icons";
import { amountFontSize } from "./BalanceText";
import { displayTyped, type KeypadKey, pressKey } from "./keypad";

export type AmountKeypadProps = {
  /** The amount as typed so far, such as "12.4". Empty means nothing typed. */
  value: string;
  onChange: (value: string) => void;
  /**
   * Enter on a keyboard, unless a button, link or text field has focus: Enter
   * there is that control's own. A key of the pad that a mouse clicked doesn't
   * count: it keeps focus, but the person has gone on to the keyboard.
   */
  onEnter?: () => void;
  currency?: string;
  /** Names the amount for assistive tech. Default "Amount". */
  label?: string;
  /** Sits between the amount and the keys: the spend sheet's Whole balance button. */
  shortcut?: ReactNode;
  disabled?: boolean;
  /** The amount display, for a sheet to put focus on as it opens: it's what a screen reader should read first. */
  amountRef?: RefObject<HTMLOutputElement | null>;
};

const ROWS: readonly (readonly KeypadKey[])[] = [
  ["1", "2", "3"],
  ["4", "5", "6"],
  ["7", "8", "9"],
  [".", "0", "backspace"],
];

const KEY_NAMES: Partial<Record<KeypadKey, string>> = { ".": "Decimal point", backspace: "Delete last digit" };

/** Physical keys a laptop user might press, mapped onto the pad's. A comma is a decimal point to some people. */
function keyFor(event: KeyboardEvent): KeypadKey | null {
  if (event.metaKey || event.ctrlKey || event.altKey) return null;
  if (/^\d$/.test(event.key)) return event.key as KeypadKey;
  if (event.key === "." || event.key === ",") return ".";
  if (event.key === "Backspace") return "backspace";
  return null;
}

function isControl(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest("button, a[href], summary") !== null;
}

function isEditable(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
}

/**
 * The dollar keypad of the spend sheet. Big keys (56px) for a thumb at the
 * register, the amount above them in mono as it's typed, at most two decimal
 * places. On a device with a keyboard, digits, "." and Backspace type too,
 * except while a text field (the note) has focus, and Enter calls `onEnter`.
 */
export function AmountKeypad({ value, onChange, onEnter, currency = "AUD", label = "Amount", shortcut, disabled = false, amountRef }: AmountKeypadProps) {
  const [refusal, setRefusal] = useState<string | null>(null);
  const refusalId = useId();

  const press = (key: KeypadKey) => {
    if (disabled) return;
    const result = pressKey(value, key);
    if (result.ok) {
      setRefusal(null);
      onChange(result.value);
    } else {
      setRefusal(result.reason);
    }
  };

  // The listener reads the latest of both through a ref, so it's added once.
  const latest = useRef({ press, onEnter });
  latest.current = { press, onEnter };
  /** The key a mouse or finger pressed last, until the keyboard presses a key or moves focus. */
  const clicked = useRef<Element | null>(null);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Tab") clicked.current = null;
      if (isEditable(event.target)) return;
      if (event.key === "Enter") {
        const onClicked = clicked.current !== null && event.target === clicked.current;
        // Or the browser would press the key again, for a held Enter too: $12 becomes $122.
        if (onClicked) event.preventDefault();
        // Not while held: the press that opened the sheet may still be down.
        if (event.repeat || event.metaKey || event.ctrlKey || event.altKey || (isControl(event.target) && !onClicked)) return;
        event.preventDefault();
        latest.current.onEnter?.();
        return;
      }
      const key = keyFor(event);
      if (key === null) return;
      event.preventDefault();
      latest.current.press(key);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const amount = displayTyped(value, currency);
  return (
    <div className="flex flex-col gap-3">
      <div className="@container flex flex-col items-center gap-1 px-2 py-2">
        <output
          ref={amountRef}
          tabIndex={-1}
          aria-label={label}
          aria-describedby={refusal === null ? undefined : refusalId}
          className={cn(
            "-mx-2 whitespace-nowrap rounded-md px-2 font-mono font-semibold text-5xl tabular-nums tracking-tight outline-hidden focus-visible:ring-2 focus-visible:ring-focus-ring",
            value === "" ? "text-fg-subtle" : "text-fg-normal"
          )}
          style={{ fontSize: amountFontSize(amount) }}
        >
          {amount}
        </output>
        <p id={refusalId} aria-live="polite" className="min-h-5 text-fg-warning text-sm">
          {refusal}
        </p>
      </div>
      {shortcut !== undefined && <div className="flex justify-center">{shortcut}</div>}
      {/* biome-ignore lint/a11y/useSemanticElements: a fieldset would bring a legend and a border; this is a labelled group of keys. */}
      <div role="group" aria-label="Keypad" className="grid grid-cols-3 gap-2">
        {ROWS.flat().map((key) => (
          <Button
            key={key}
            type="button"
            variant="outline"
            intent="neutral"
            size="xl"
            disabled={disabled}
            aria-label={KEY_NAMES[key]}
            onClick={(event) => {
              // `detail` counts a pointer's clicks. It is 0 when the keyboard pressed the key.
              clicked.current = event.detail > 0 ? event.currentTarget : null;
              press(key);
            }}
            className="h-14 min-w-0 px-0 font-mono text-2xl tabular-nums [&_svg]:size-6"
          >
            {key === "backspace" ? <BackspaceIcon /> : key}
          </Button>
        ))}
      </div>
    </div>
  );
}

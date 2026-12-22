import type { ToastProps } from "@sixthshift/design-system/toast";
import { cn } from "@sixthshift/design-system/utils";
import { useEffect, useRef } from "react";
import { TOAST_FULL_WIDTH_CLASS } from "../shell/AppShell";

function CloseIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M18 6 6 18M6 6l12 12" />
    </svg>
  );
}

/**
 * The look of the toast after a save: a dark bar the width of the phone, the
 * amount and what's left on one line (any warning beneath it), and Undo as a full 44px button beside
 * it, where a thumb finds it in the eight seconds it's offered. The design
 * system's toast puts its action in as an inline link, too small to hit at a
 * register. Plugged into the app's toast stack through `component`, so it
 * honours `open` and `onClose` as the stack expects.
 */
export function EntryToastView({ title, children, action, onAction, onClose, open = true }: ToastProps) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    if (!open) onCloseRef.current?.();
  }, [open]);
  if (!open) return null;
  return (
    <div
      role="status"
      className={cn(TOAST_FULL_WIDTH_CLASS, "flex animate-fade-in items-center gap-1 rounded-xl bg-bg-strong py-1.5 pr-1.5 pl-4 text-fg-on-strong shadow-lg")}
    >
      <div className="min-w-0 flex-1">
        <p className="font-medium tabular-nums">{title}</p>
        {children !== undefined && <p className="text-sm">{children}</p>}
      </div>
      {action !== undefined && (
        <button
          type="button"
          onClick={onAction}
          className="h-11 shrink-0 cursor-pointer rounded-lg px-4 font-semibold text-base underline-offset-2 hover:bg-white/10 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-focus-ring"
        >
          {action}
        </button>
      )}
      <button
        type="button"
        aria-label="Dismiss"
        onClick={onClose}
        className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-lg opacity-70 hover:bg-white/10 hover:opacity-100 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-focus-ring"
      >
        <CloseIcon />
      </button>
    </div>
  );
}

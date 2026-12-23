import { Button } from "@sixthshift/design-system/button";
import { Message } from "@sixthshift/design-system/message";
import { Spinner } from "@sixthshift/design-system/spinner";
import type { ErrorComponentProps } from "@tanstack/react-router";
import { AppLink } from "../ui/AppLink";
import { usePageHeading } from "./usePageHeading";

/**
 * Something is on its way: a page's chunk, or the phone's copy being read.
 * Usually a few milliseconds, so the spinner fades in only after a beat and a
 * fast load shows nothing at all rather than a flash.
 */
export function RoutePending({ label = "Loading" }: { label?: string }) {
  return (
    <div role="status" className="flex min-h-48 items-center justify-center p-6">
      <span className="animate-[fade-in_200ms_ease-out_300ms_both] text-fg-subtle">
        <Spinner size="lg" />
      </span>
      <span className="sr-only">{label}</span>
    </div>
  );
}

/** The words for an error a page couldn't recover from. A dropped connection reads as that, not as a crash. */
export function describeError(error: unknown): { title: string; detail: string } {
  const offline = typeof navigator !== "undefined" && navigator.onLine === false;
  const network = error instanceof TypeError && /fetch|network|load/i.test(error.message);
  if (offline || network) return { title: "Can't reach Tally", detail: "Check the connection and try again. Cards already on this device still work." };
  const message = error instanceof Error && error.message ? error.message : "Something went wrong.";
  return { title: "Something went wrong", detail: message };
}

/** A route that threw while drawing. Retry draws it again; Home is always a way out. */
export function RouteError({ error, reset }: ErrorComponentProps) {
  const { title, detail } = describeError(error);
  const heading = usePageHeading(title);
  return (
    <div className="mx-auto flex min-h-dvh max-w-xl flex-col gap-4 bg-bg-subtle p-4 pt-[max(1rem,env(safe-area-inset-top))]">
      <h1 ref={heading} tabIndex={-1} className="font-semibold text-xl outline-hidden">
        {title}
      </h1>
      <Message intent="danger">{detail}</Message>
      <div className="flex gap-2">
        <Button variant="solid" intent="brand" size="lg" className="h-11" onClick={reset}>
          Try again
        </Button>
        <Button asChild variant="outline" intent="neutral" size="lg" className="h-11">
          <AppLink href="/">Go to cards</AppLink>
        </Button>
      </div>
    </div>
  );
}

export function RouteNotFound() {
  const heading = usePageHeading("Nothing here");
  return (
    <div className="mx-auto flex min-h-dvh max-w-xl flex-col gap-4 bg-bg-subtle p-4 pt-[max(1rem,env(safe-area-inset-top))]">
      <h1 ref={heading} tabIndex={-1} className="font-semibold text-xl outline-hidden">
        Nothing here
      </h1>
      <p className="text-fg-subtle">There's no page at this address.</p>
      <div>
        <Button asChild variant="outline" intent="neutral" size="lg" className="h-11">
          <AppLink href="/">Go to cards</AppLink>
        </Button>
      </div>
    </div>
  );
}

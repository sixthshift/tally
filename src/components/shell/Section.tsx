import { Card } from "@sixthshift/design-system/card";
import { cn } from "@sixthshift/design-system/utils";
import { type ReactNode, useId } from "react";
import { AppLink } from "../ui/AppLink";
import { ChevronRightIcon } from "../ui/icons";

/**
 * A titled part of a page: an `h2` on the page's base surface, with whatever
 * it holds beneath. `aside` sits at its right, for a count or a quiet link.
 */
export function Section({ title, aside, children, className }: { title: string; aside?: ReactNode; children: ReactNode; className?: string }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={cn("flex flex-col gap-2.5", className)}>
      <div className="flex min-h-6 items-baseline justify-between gap-3 px-1">
        <h2 id={id} className="font-semibold text-fg-normal">
          {title}
        </h2>
        {aside !== undefined && <div className="text-fg-subtle text-sm">{aside}</div>}
      </div>
      {children}
    </section>
  );
}

/**
 * The one surface a list of rows sits in. Rows are divided by hairlines and
 * carry their own padding, so a row's tap target runs edge to edge.
 */
export function DataCard({ children, className, ...rest }: { children: ReactNode; className?: string } & React.HTMLAttributes<HTMLDivElement>) {
  return (
    <Card size="sm" className={cn("flex flex-col divide-y divide-border-subtle overflow-hidden rounded-xl border-border-subtle p-0", className)} {...rest}>
      {children}
    </Card>
  );
}

const TAP_ROW =
  "flex min-h-14 w-full cursor-pointer items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-bg-subtle-hovered active:bg-bg-subtle-pressed focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-inset disabled:cursor-not-allowed disabled:opacity-50";

type TapRowProps = {
  icon?: ReactNode;
  label: ReactNode;
  description?: ReactNode;
  /** At the right, before a link's chevron: a count, or a badge. */
  aside?: ReactNode;
  className?: string;
};

function TapRowBody({ icon, label, description, aside }: TapRowProps) {
  return (
    <>
      {icon !== undefined && <span className="shrink-0 text-fg-subtle">{icon}</span>}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="break-words font-medium">{label}</span>
        {description !== undefined && <span className="break-words text-fg-subtle text-sm">{description}</span>}
      </span>
      {aside !== undefined && <span className="shrink-0 text-fg-subtle text-sm">{aside}</span>}
    </>
  );
}

/** A row that goes somewhere: the whole of it is the link. */
export function LinkRow({ href, className, ...body }: TapRowProps & { href: string }) {
  return (
    <AppLink href={href} className={cn(TAP_ROW, className)}>
      <TapRowBody {...body} />
      <span className="shrink-0 text-fg-subtle">
        <ChevronRightIcon size={18} />
      </span>
    </AppLink>
  );
}

/** A row that does something: the whole of it is the button. */
export function ActionRow({ onClick, disabled, busy, className, ...body }: TapRowProps & { onClick: () => void; disabled?: boolean; busy?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled || busy} aria-busy={busy || undefined} className={cn(TAP_ROW, className)}>
      <TapRowBody {...body} />
    </button>
  );
}

/** A setting or fact: label (and a line of description) on the left, a value or control on the right, wrapping under on a narrow phone. */
export function Row({ label, description, children, className }: { label: ReactNode; description?: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3", className)}>
      <div className="flex min-w-0 flex-1 basis-40 flex-col gap-0.5">
        <span className="break-words font-medium text-fg-normal">{label}</span>
        {description !== undefined && <span className="break-words text-fg-subtle text-sm">{description}</span>}
      </div>
      {children !== undefined && <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

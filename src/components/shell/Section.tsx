import { Card } from "@sixthshift/design-system/card";
import { SectionTitle } from "@sixthshift/design-system/section-title";
import { cn } from "@sixthshift/design-system/utils";
import { type ReactNode, useId } from "react";

/**
 * A titled part of a page: a small-caps `h2` label on the page's base
 * surface, with whatever it holds beneath. `aside` sits at the label's right,
 * for a count or a quiet link.
 */
export function Section({ title, aside, children, className }: { title: string; aside?: ReactNode; children: ReactNode; className?: string }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={cn("flex flex-col gap-2", className)}>
      <div className="flex min-h-6 items-end justify-between gap-3 px-1">
        <SectionTitle as="h2" id={id}>
          {title}
        </SectionTitle>
        {aside !== undefined && <div className="text-fg-subtle text-sm">{aside}</div>}
      </div>
      {children}
    </section>
  );
}

/**
 * The one elevated surface a list of rows sits in. Rows are divided by
 * hairlines and carry their own padding, so a row's tap target runs edge to edge.
 */
export function DataCard({ children, className, ...rest }: { children: ReactNode; className?: string } & React.HTMLAttributes<HTMLDivElement>) {
  return (
    <Card variant="elevated" size="sm" className={cn("flex flex-col divide-y divide-border-subtle overflow-hidden p-0", className)} {...rest}>
      {children}
    </Card>
  );
}

/** The lines below the cards: what isn't needed at the register. A link, or a `<summary>`. */
export const QUIET_LINE =
  "flex min-h-12 items-center gap-3 rounded-lg px-3 @max-narrow:flex-wrap @max-narrow:gap-x-2 @max-narrow:gap-y-0 @max-narrow:px-2 text-fg-subtle transition-colors hover:bg-bg-subtle-hovered hover:text-fg-normal focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-focus-ring";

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

import { useComponents } from "@sixthshift/design-system/components";
import type { ComponentType, ReactNode } from "react";

export type AppLinkProps = {
  href: string;
  className?: string;
  children: ReactNode;
  "aria-current"?: "page" | undefined;
  "aria-label"?: string | undefined;
};

/**
 * A link that navigates through whatever link component the app registered with
 * the design system's `ComponentsProvider` (a TanStack Router adapter, so moving
 * between pages doesn't reload the shell). With no provider it is a plain `<a>`.
 *
 * The design system types its `Link` as taking only `href`, `className`, `title`
 * and `children`, so `aria-current` and `aria-label` can't be named. Its default
 * link spreads every prop onto the `<a>`, and the app's adapter must do the same;
 * the cast below admits the two attributes that make tabs and icon links accessible.
 */
export function AppLink(props: AppLinkProps) {
  const { Link } = useComponents();
  const Loose = Link as ComponentType<AppLinkProps>;
  return <Loose {...props} />;
}

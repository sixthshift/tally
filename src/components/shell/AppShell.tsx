import { cn } from "@sixthshift/design-system/utils";
import type { ComponentType, ReactNode } from "react";
import { AppLink } from "../ui/AppLink";
import { ActivityIcon, CardsIcon, ChevronLeftIcon, SettingsIcon } from "../ui/icons";
import { usePageHeading } from "./usePageHeading";
import { useWide } from "./useWide";

/** The three places the bottom bar goes. */
export type NavPlace = "cards" | "activity" | "settings";

export const NAV_ITEMS: readonly { place: NavPlace; href: string; label: string; Icon: ComponentType<{ size?: number }> }[] = [
  { place: "cards", href: "/", label: "Cards", Icon: CardsIcon },
  { place: "activity", href: "/activity", label: "Activity", Icon: ActivityIcon },
  { place: "settings", href: "/settings", label: "Settings", Icon: SettingsIcon },
];

export type AppShellBack = { href: string } | { onBack: () => void };

export type AppShellProps = {
  /** The page's title: its `h1`, and the document's title. Never a card's number or PIN: titles stay in the browser's history. */
  title: string;
  /**
   * Shows a Back control at the left of the top bar: a link with `href`, or a
   * button with `onBack`. A page with one is a step in from a tab, so it gives
   * the tabs' room to its own work.
   */
  back?: AppShellBack;
  /** Controls at the right of the top bar, such as a card page's Edit. */
  actions?: ReactNode;
  /** Which of the three places this page is in. A wide window marks it on every page. */
  current?: NavPlace;
  /** A quiet line under a tab's title, such as Home's sync line. */
  status?: ReactNode;
  /** The card this page is about: the top of the page is drawn as it, down to `hero`. */
  tone?: { "data-tone": number | "spent"; className: string };
  /** What the top of the page holds under its title, in the card's colours. The page's first block rises over its end. */
  hero?: ReactNode;
  /** Has a layout of its own for a wide window, so its content gets the whole width. */
  wide?: boolean;
  /**
   * A full-width bar pinned to the bottom, for a page whose one primary
   * action must sit under the thumb: the card page's Log spend. A wide window
   * has room for it in the page, so the card page leaves it out there.
   */
  actionBar?: ReactNode;
  children: ReactNode;
};

/** The bottom bar's `h-16` row, its top rule, and the padding that grows into the iPhone home indicator. */
const NAV_HEIGHT = "[--nav-height:calc(4rem_+_1px_+_env(safe-area-inset-bottom))]";
const NO_NAV = "[--nav-height:0px]";

/**
 * Pass to `OverlayProvider`'s `toastClassName`, so the toast stack (bottom
 * centre by default) clears the bottom bar, whichever a page has.
 */
export const TOAST_ABOVE_NAV_CLASS = "bottom-[calc(env(safe-area-inset-bottom)_+_5.75rem)] lg:bottom-6";

/**
 * The width every toast that matters takes: the phone's, less a margin, so a
 * danger message reads in two lines rather than a narrow column of six. The
 * entry toast (EntryToastView) and the danger toasts both use it.
 */
export const TOAST_FULL_WIDTH_CLASS = "w-[calc(100vw-2rem)] max-w-md";

/** 44px, and larger with large text, but never so large that a shop's name has no room between two of them. */
export const BAR_ICON_SIZE = "size-11 max-h-[max(44px,15vw)] max-w-[max(44px,15vw)]";

/** A round icon control in the top bar. It takes the colour of what it sits on, so it works on a card too. */
export const BAR_ICON = `${BAR_ICON_SIZE} flex shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors hover:bg-current/10 active:bg-current/15 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-current`;

function BackControl({ back }: { back: AppShellBack }) {
  if ("href" in back) {
    return (
      <AppLink href={back.href} aria-label="Back" className={BAR_ICON}>
        <ChevronLeftIcon size={24} />
      </AppLink>
    );
  }
  return (
    <button type="button" aria-label="Back" onClick={back.onBack} className={BAR_ICON}>
      <ChevronLeftIcon size={24} />
    </button>
  );
}

/** The three places: tabs under the thumb on a phone, a sidebar on a wide window. */
function MainNav({ current }: { current: NavPlace | undefined }) {
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-app-bar border-border-subtle border-t bg-bg-normal pb-[env(safe-area-inset-bottom)] lg:inset-y-0 lg:right-auto lg:w-60 lg:border-t-0 lg:border-r lg:px-3 lg:py-6"
    >
      <p aria-hidden="true" className="hidden px-3 pb-6 font-bold text-2xl tracking-tight lg:block">
        Tally
      </p>
      <ul className="mx-auto flex h-16 max-w-xl px-2 lg:h-auto lg:flex-col lg:gap-1 lg:px-0">
        {NAV_ITEMS.map(({ place, href, label, Icon }) => {
          const here = place === current;
          return (
            <li key={place} className="flex min-w-0 flex-1">
              <AppLink
                href={href}
                aria-current={here ? "page" : undefined}
                className={cn(
                  "flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-lg text-xs transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-inset lg:min-h-12 lg:flex-row lg:justify-start lg:gap-3 lg:px-3 lg:text-base",
                  here
                    ? "font-semibold text-fg-brand lg:bg-bg-brand-subtle lg:text-fg-on-brand-subtle lg:dark:bg-bg-brand-subtle-hovered"
                    : "font-medium text-fg-subtle hover:text-fg-normal lg:hover:bg-bg-subtle-hovered"
                )}
              >
                <Icon size={24} />
                {label}
              </AppLink>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/**
 * The frame every signed-in page sits in. On a phone it is one column: the
 * three tabs open with a large title over the tabs themselves, where a thumb
 * reaches them, and a page a step in has a Back control instead. On a wide
 * window the tabs are a sidebar, on every page, and a page may use the width
 * (`wide`). A card's own page is headed by the card (`tone` and `hero`).
 *
 * Both ends pad themselves into the safe areas (`viewport-fit=cover` is set in
 * root.tsx), so nothing sits under the notch or the home indicator.
 *
 * Presentational: links go through `AppLink`, so register the router's link
 * with the design system's `ComponentsProvider` to navigate without reloads.
 */
export function AppShell({ title, back, actions, current, status, tone, hero, wide = false, actionBar, children }: AppShellProps) {
  const heading = usePageHeading(title);
  const wideWindow = useWide();
  const tabs = back === undefined;
  const column = cn("mx-auto w-full max-w-xl lg:max-w-6xl", wide && "md:max-w-3xl");
  const bar = (
    <div className={cn(column, "flex items-center gap-1 px-2 py-1 lg:px-6", tabs ? "min-h-18 pt-3 lg:min-h-24 lg:pt-6" : "min-h-14 lg:min-h-18 lg:pt-3")}>
      {back !== undefined && <BackControl back={back} />}
      <div className={cn("flex min-w-0 flex-1 flex-col", tabs && "pl-2")}>
        {/* A long merchant wraps to a second line rather than losing its end. */}
        <h1
          ref={heading}
          tabIndex={-1}
          className={cn("line-clamp-2 break-words leading-snug outline-hidden", tabs ? "font-bold text-3xl tracking-tight" : "font-semibold text-lg")}
        >
          {title}
        </h1>
        {status}
      </div>
      {actions !== undefined && <div className="flex shrink-0 items-center gap-1 pr-1">{actions}</div>}
    </div>
  );
  return (
    <div className={cn("flex min-h-dvh flex-col bg-bg-subtle text-fg-normal lg:pl-60", tabs ? NAV_HEIGHT : NO_NAV)}>
      {(tabs || wideWindow) && <MainNav current={current} />}
      {tone === undefined ? (
        <header className={cn("bg-bg-subtle pt-[env(safe-area-inset-top)]", !tabs && "sticky top-0 z-content-sticky")}>{bar}</header>
      ) : (
        <div {...tone} className={cn(tone.className, "card-ribbon pt-[env(safe-area-inset-top)]")}>
          <header>{bar}</header>
          {hero !== undefined && <div className={cn(column, "@container px-5 pt-2 pb-16 lg:px-8 lg:pb-20")}>{hero}</div>}
        </div>
      )}
      <main
        className={cn(
          column,
          "@container relative min-w-0 flex-1 px-4 lg:px-8",
          hero === undefined ? "pt-3" : "-mt-11",
          // Every page starts from the same left edge, and lines of text stay short enough to read.
          !wide && "lg:*:max-w-3xl",
          "lg:pb-12",
          actionBar === undefined ? "pb-[calc(var(--nav-height)+env(safe-area-inset-bottom)+2rem)]" : "pb-[calc(env(safe-area-inset-bottom)+7rem)]"
        )}
      >
        {children}
      </main>
      {actionBar !== undefined && (
        <div className="fixed inset-x-0 bottom-(--nav-height) z-app-bar lg:left-60 bg-linear-to-t from-60% from-bg-subtle to-transparent pt-6 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <div className={cn(column, "flex gap-2 px-4 lg:px-8")}>{actionBar}</div>
        </div>
      )}
    </div>
  );
}

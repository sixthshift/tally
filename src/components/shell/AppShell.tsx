import { Button } from "@sixthshift/design-system/button";
import { cn } from "@sixthshift/design-system/utils";
import type { ComponentType, ReactNode } from "react";
import { AppLink } from "../ui/AppLink";
import { ActivityIcon, CardsIcon, ChevronLeftIcon, PlusIcon, SettingsIcon } from "../ui/icons";
import { usePageHeading } from "./usePageHeading";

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
  /** Shows a Back control at the left of the top bar: a link with `href`, or a button with `onBack`. */
  back?: AppShellBack;
  /** Controls at the right of the top bar, such as a card page's Edit. */
  actions?: ReactNode;
  /** Which tab is marked current. Omit on a page that isn't one of the three, such as Add card. */
  current?: NavPlace;
  /** The floating action, such as Home's Add card. `FloatingActionButton` is made for it. */
  fab?: ReactNode;
  /**
   * A full-width bar pinned above the bottom nav, for a page whose one primary
   * action must sit under the thumb: the card page's Log spend. Use it or `fab`, not both.
   */
  actionBar?: ReactNode;
  children: ReactNode;
};

// The bottom bar's real height: its `h-16` row, its top rule, and the padding
// that grows into the iPhone home indicator. Everything that must clear the bar
// (the page's bottom padding, the floating action) is measured from this.
const NAV_HEIGHT = "[--nav-height:calc(4rem_+_1px_+_env(safe-area-inset-bottom))]";

/**
 * Pass to `OverlayProvider`'s `toastClassName`, so the toast stack (bottom
 * centre by default) clears the bottom bar and a floating action above it.
 * Written out in full because the stack portals outside the shell, where
 * `--nav-height` isn't defined.
 */
export const TOAST_ABOVE_NAV_CLASS = "bottom-[calc(4rem_+_1px_+_env(safe-area-inset-bottom)_+_5.5rem)]";

/**
 * The width every toast that matters takes: the phone's, less a margin, so a
 * danger message reads in two lines rather than a narrow column of six. The
 * entry toast (EntryToastView) and the danger toasts both use it.
 */
export const TOAST_FULL_WIDTH_CLASS = "w-[calc(100vw-2rem)] max-w-md";

/** 44px, and larger with large text, but never so large that a shop's name has no room between two of them. */
export const BAR_ICON_SIZE = "size-11 max-h-[max(44px,15vw)] max-w-[max(44px,15vw)]";

const ICON_TARGET = `${BAR_ICON_SIZE} flex shrink-0 cursor-pointer items-center justify-center rounded-md text-fg-normal transition-colors hover:bg-bg-subtle-hovered active:bg-bg-subtle-pressed focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-focus-ring`;

function BackControl({ back }: { back: AppShellBack }) {
  if ("href" in back) {
    return (
      <AppLink href={back.href} aria-label="Back" className={ICON_TARGET}>
        <ChevronLeftIcon size={22} />
      </AppLink>
    );
  }
  return (
    <button type="button" aria-label="Back" onClick={back.onBack} className={ICON_TARGET}>
      <ChevronLeftIcon size={22} />
    </button>
  );
}

function BottomNav({ current }: { current: NavPlace | undefined }) {
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-app-bar border-border-normal border-t bg-bg-normal pb-[env(safe-area-inset-bottom)]">
      <ul className="mx-auto flex h-16 max-w-xl">
        {NAV_ITEMS.map(({ place, href, label, Icon }) => {
          const here = place === current;
          return (
            <li key={place} className="flex min-w-0 flex-1">
              <AppLink
                href={href}
                aria-current={here ? "page" : undefined}
                className={cn(
                  "flex min-w-0 flex-1 flex-col items-center justify-center gap-1 font-medium text-xs transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-inset",
                  here ? "text-fg-normal" : "text-fg-subtle hover:text-fg-normal"
                )}
              >
                {/* The current place takes the neutral "selected" fill, not brand: brand is the primary action's alone. */}
                <span className={cn("flex h-7 w-14 max-w-full items-center justify-center rounded-full transition-colors", here && "bg-bg-subtle-pressed")}>
                  <Icon size={20} />
                </span>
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
 * The phone-first frame every signed-in page sits in: a sticky top bar with the
 * title and an optional Back, one centred column of content, a floating action
 * above the bottom bar, and the bottom bar itself (Cards, Activity, Settings),
 * where a thumb reaches it.
 *
 * Both bars pad themselves into the safe areas (`viewport-fit=cover` is set in
 * root.tsx), so nothing sits under the notch or the home indicator.
 *
 * Presentational: links go through `AppLink`, so register the router's link
 * with the design system's `ComponentsProvider` to navigate without reloads.
 */
export function AppShell({ title, back, actions, current, fab, actionBar, children }: AppShellProps) {
  const lifted = fab !== undefined || actionBar !== undefined;
  const heading = usePageHeading(title);
  return (
    <div className={cn("flex min-h-dvh flex-col bg-bg-subtle text-fg-normal", NAV_HEIGHT)}>
      <header className="sticky top-0 z-content-sticky border-border-subtle border-b bg-bg-subtle pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex min-h-14 w-full max-w-xl items-center gap-1 px-2 py-1">
          {back !== undefined && <BackControl back={back} />}
          {/* A long merchant wraps to a second line rather than losing its end. */}
          <h1
            ref={heading}
            tabIndex={-1}
            className={cn("line-clamp-2 min-w-0 flex-1 break-words font-semibold text-lg leading-snug outline-hidden", back === undefined && "pl-2")}
          >
            {title}
          </h1>
          {actions !== undefined && <div className="flex shrink-0 items-center gap-1">{actions}</div>}
        </div>
      </header>
      {/* Bottom padding clears the bar, plus the floating action when there is one, so the last row can scroll into view. */}
      <main
        className={cn(
          "@container mx-auto w-full min-w-0 max-w-xl flex-1 px-4 pt-4",
          lifted ? "pb-[calc(var(--nav-height)+6rem)]" : "pb-[calc(var(--nav-height)+1.5rem)]"
        )}
      >
        {children}
      </main>
      {fab !== undefined && (
        <div className="pointer-events-none fixed inset-x-0 bottom-[calc(var(--nav-height)+1rem)] z-app-bar">
          <div className="mx-auto flex max-w-xl justify-end px-4">
            <div className="pointer-events-auto">{fab}</div>
          </div>
        </div>
      )}
      {actionBar !== undefined && (
        <div className="fixed inset-x-0 bottom-(--nav-height) z-app-bar border-border-subtle border-t bg-bg-subtle/95 backdrop-blur-sm">
          <div className="mx-auto flex max-w-xl gap-2 px-4 py-3">{actionBar}</div>
        </div>
      )}
      <BottomNav current={current} />
    </div>
  );
}

export type FloatingActionButtonProps = ({ href: string; onClick?: never } | { onClick: () => void; href?: never }) & {
  /** The accessible name, and the button's tooltip; the button itself shows a plus. */
  label: string;
};

// The design system's brand Button, made a 56px circle and lifted, because it floats over the list.
// It grows with the text only to 18% of the screen, or it would hide the cards beneath it.
const FAB = "size-14 max-h-[max(44px,18vw)] max-w-[max(44px,18vw)] rounded-full p-0 shadow-lg [&_svg]:size-6";

/**
 * How far a list under the floating action keeps its right-hand column (the
 * balances) from the card's edge, so the button never sits over one: the
 * button's width and 12px of air. Home's rows take it (`CardList`'s
 * `clearFab`), and `CardRow` pads whatever holds the balance by it.
 */
export const FAB_CLEARANCE_CLASS = "[--fab-clearance:calc(min(3.5rem,max(44px,18vw))+0.75rem)]";

/**
 * The shell's floating action: a round brand button with a plus. It is the
 * page's one primary action, so it is the one solid brand fill on the
 * screen. Compact, and with `FAB_CLEARANCE_CLASS` on the list beneath it, it
 * never covers a balance.
 */
export function FloatingActionButton({ href, onClick, label }: FloatingActionButtonProps) {
  if (href !== undefined) {
    return (
      <Button asChild variant="solid" intent="brand" size="xl" className={FAB}>
        <AppLink href={href} aria-label={label}>
          <PlusIcon />
        </AppLink>
      </Button>
    );
  }
  return (
    <Button type="button" variant="solid" intent="brand" size="xl" onClick={onClick} aria-label={label} className={FAB}>
      <PlusIcon />
    </Button>
  );
}

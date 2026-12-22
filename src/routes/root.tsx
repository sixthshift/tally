import { ComponentsProvider } from "@sixthshift/design-system/components";
import { bootstrapTheme } from "@sixthshift/design-system/hooks";
import { OverlayProvider, toast } from "@sixthshift/design-system/overlay";
import { createRootRoute, HeadContent, Outlet, Scripts, useNavigate, useRouter, useRouterState } from "@tanstack/react-router";
import { type AnchorHTMLAttributes, type MouseEvent, type ReactNode, useEffect, useState } from "react";
import { useSession, useSignOutOwed, watchSignOut } from "../client/auth";
import {
  onRejected,
  onSavedToDeleted,
  type Rejection,
  type SavedToDeleted,
  startLocal,
  startSync,
  stopSync,
  useLeftBehind,
  useLocalCopy,
  whenNothingToLose,
} from "../client/data";
import type { LeftBehind } from "../client/store/localStore";
import { TOAST_ABOVE_NAV_CLASS, TOAST_FULL_WIDTH_CLASS } from "../components/shell/AppShell";
import { RoutePending } from "../components/shell/RouteStates";
import { useWaitingToasts } from "../components/ui/useWaitingToasts";
import { registerServiceWorker, updateNotice } from "../lib/sw";
import { useHydrated } from "../lib/useHydrated";
import appCss from "../styles.css?url";

// PWA colours are literal hex because a manifest can't read CSS. They mirror
// src/styles/theme.css: --bg-brand is brand-600 #8c447c in light, and this is brand-400
// #c381b4 in dark; the body's --bg-subtle is neutral-50 #fafafc and neutral-950
// #16161c. public/manifest.webmanifest carries the light pair. The
// theme-color metas carry both and live in RootDocument, not head():
// HeadContent keeps one meta per name, which would drop one of the two.
const themeColorLight = "#8c447c";
const themeColorDark = "#c381b4";

// Paint the theme attribute before first render so the shell does not flash
// light in a dark OS. A stored "light" or "dark" wins; otherwise the OS decides.
const themeScript = `try{var t=JSON.parse(localStorage.getItem("theme")||'"system"');document.documentElement.dataset.theme=t==="light"||t==="dark"?t:(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light")}catch(e){}`;

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { title: "Tally" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "default" },
      { name: "apple-mobile-web-app-title", content: "Tally" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "icon", href: "/icons/icon.svg", type: "image/svg+xml" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png", sizes: "180x180" },
    ],
    scripts: [{ children: themeScript }],
  }),
  shellComponent: RootDocument,
  component: RootComponent,
});

/** The pages a signed-out visitor may open (docs/spec.md §10). */
const SIGNED_OUT_PATHS = [/^\/signin\/?$/, /^\/setup\/?$/, /^\/invite\//, /^\/link\//];

export function isSignedOutPath(pathname: string): boolean {
  return SIGNED_OUT_PATHS.some((path) => path.test(pathname));
}

/**
 * The design system's `Link`, as the router's: navigates without reloading
 * the shell, and passes every prop to the `<a>` untouched. Not TanStack's own
 * `Link`, which stamps `aria-current="page"` on any link whose path is a
 * prefix of the current one, so "/" would be "current" on every page.
 */
function RouterLink({ href, onClick, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  const router = useRouter();
  const follow = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event);
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (props.target !== undefined && props.target !== "_self") return;
    if (!href.startsWith("/") || href.startsWith("//")) return;
    event.preventDefault();
    void router.navigate({ href });
  };
  return <a href={href} onClick={follow} {...props} />;
}

const components = { Link: RouterLink };

const ENTRY_WORDS = { spend: "spend", topup: "top up", check: "balance check", void: "undo" } as const;

/** "Your spend on Myer couldn't be saved": one toast per refused entry, naming the card. */
export function rejectionMessage(rejection: Rejection): string {
  const card = rejection.card?.merchant ?? "a card that's gone";
  return `Your ${ENTRY_WORDS[rejection.entry.kind]} on ${card} couldn't be saved`;
}

/** "Your spend on Myer was saved, but the card has been deleted": one toast per entry, as for refusals. */
export function savedToDeletedMessage({ entry, card }: SavedToDeleted): string {
  return `Your ${ENTRY_WORDS[entry.kind]} on ${card?.merchant ?? "a card"} was saved, but the card has been deleted`;
}

const REJECTION_REASONS: Record<string, string> = {
  not_found: "You can't see that card any more. If you used it, tell whoever has it.",
  void_of_void: "An undo can't be undone.",
  void_target_already_voided: "It was already undone.",
  void_target_not_found: "The entry it undid is gone.",
};

/** What to say when the phone changes hands with entries still unsent: whose, and what they need. */
export function leftBehindNotice({ name, count, saved }: LeftBehind): { title: string; body: string } {
  const [changes, they] = count === 1 ? ["1 change", "It"] : [`${count} changes`, "They"];
  return saved
    ? {
        title: `${changes} ${name} logged here ${count === 1 ? "hasn't" : "haven't"} been sent`,
        body: `${they}'ll be sent when ${name} next signs in on this phone.`,
      }
    : {
        title: `${changes} ${name} logged here ${count === 1 ? "isn't" : "aren't all"} saved`,
        body: `Keep Tally open until ${name} signs in on this phone again. Closing it loses ${count === 1 ? "it" : "any that aren't saved"}.`,
      };
}

/**
 * The data side of the shell: read the local copy, sync while signed in, and
 * apply the signed-out rules (§10). The session check failing (no signal) is
 * not being signed out: the phone keeps working from its copy, as whoever
 * the copy belongs to, and the next sync finds out.
 */
/** How long the session check may take before sync stops waiting for it. A healthy server answers in well under a second. */
export const SESSION_WAIT_MS = 5_000;

function useLocalData() {
  const session = useSession();
  const signOutOwed = useSignOutOwed() !== undefined;
  const copy = useLocalCopy();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (state) => state.location.pathname });

  useEffect(() => {
    // First, so that a copy which should have gone is deleted rather than drawn.
    watchSignOut();
    startLocal();
  }, []);

  const signedOut = !session.isPending && !session.data && !session.error;
  // A session check that hangs (weak signal: the connection opens and is never
  // answered) would hold sync back for good, and the sync line would say
  // "Sending…" for ever. Past SESSION_WAIT_MS it counts as failed, like an
  // error: sync starts as the phone's copy's user, its calls time out in turn,
  // and the line says "Can't reach Tally".
  const [sessionSlow, setSessionSlow] = useState(false);
  useEffect(() => {
    if (!session.isPending) return setSessionSlow(false);
    const timer = setTimeout(() => setSessionSlow(true), SESSION_WAIT_MS);
    return () => clearTimeout(timer);
  }, [session.isPending]);
  const userId = session.data?.user.id ?? (session.error || (session.isPending && sessionSlow) ? copy.userId : undefined);

  useEffect(() => {
    if (userId !== undefined) startSync(userId);
    else if (signedOut) {
      stopSync();
      // Another tab's sign-out ends the session a moment before it deletes the
      // copy, so look again whenever this tab is looked at.
      document.addEventListener("visibilitychange", stopSync);
      return () => document.removeEventListener("visibilitychange", stopSync);
    }
  }, [userId, signedOut]);

  const leftBehind = useLeftBehind();
  useEffect(() => {
    if (leftBehind === undefined) return;
    const { title, body } = leftBehindNotice(leftBehind);
    // Sticky: it asks for something, and whoever it's about may not be the one looking.
    const notice = toast({ intent: leftBehind.saved ? "neutral" : "danger", className: TOAST_FULL_WIDTH_CLASS, title, children: body, duration: 0 });
    return () => notice.close();
  }, [leftBehind]);

  useEffect(() => {
    const nothingToShow = signOutOwed || (copy.loaded && !copy.present);
    if (signedOut && nothingToShow && !isSignedOutPath(pathname)) void navigate({ to: "/signin", replace: true });
  }, [signedOut, signOutOwed, copy.loaded, copy.present, pathname, navigate]);

  useEffect(
    () =>
      onRejected((rejections) => {
        for (const rejection of rejections) {
          toast({ intent: "danger", className: TOAST_FULL_WIDTH_CLASS, title: rejectionMessage(rejection), children: REJECTION_REASONS[rejection.reason] });
        }
      }),
    []
  );
  useEffect(
    () =>
      onSavedToDeleted((saved) => {
        for (const one of saved) {
          toast({
            intent: "warning",
            className: TOAST_FULL_WIDTH_CLASS,
            title: savedToDeletedMessage(one),
            children: "It still counts if the card is restored.",
          });
        }
      }),
    []
  );
}

function RootComponent() {
  useLocalData();
  // Follows the OS while Appearance is "system", and other tabs' choices (Settings › Appearance).
  useEffect(() => bootstrapTheme(), []);
  // The server drew the shell with the pending view where the page goes
  // (src/server/shellMode.ts). Hydration must draw the same, so the page waits
  // one render: its chunk is often already in the service worker's cache, and
  // drawn during hydration it would not match. The router no longer holds the
  // pending view for a minimum time (src/router.tsx), so this is what keeps
  // the two in step, and it costs a single render rather than half a second.
  const hydrated = useHydrated();
  const toasts = useWaitingToasts();
  return (
    <ComponentsProvider components={components}>
      <OverlayProvider toasts={toasts} toastClassName={TOAST_ABOVE_NAV_CLASS}>
        {hydrated ? <Outlet /> : <RoutePending />}
      </OverlayProvider>
    </ComponentsProvider>
  );
}

function RootDocument({ children }: { children: ReactNode }) {
  // Client-only, production-only: public/sw.js exists only in a build, and a
  // worker in dev would serve stale modules over Vite's. A deploy that lands
  // while the app is open offers itself as a notice rather than taking over.
  useEffect(() => {
    registerServiceWorker(typeof navigator === "undefined" ? undefined : navigator, import.meta.env.PROD, {
      onUpdateReady: (waiting) => void toast(updateNotice(waiting, whenNothingToLose)),
      whenSafe: whenNothingToLose,
    });
  }, []);
  return (
    <html lang="en-AU" suppressHydrationWarning>
      <head>
        <HeadContent />
        <meta name="theme-color" content={themeColorLight} media="(prefers-color-scheme: light)" />
        <meta name="theme-color" content={themeColorDark} media="(prefers-color-scheme: dark)" />
      </head>
      <body className="bg-bg-subtle text-fg-normal">
        {children}
        <Scripts />
      </body>
    </html>
  );
}

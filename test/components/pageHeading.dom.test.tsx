// Telling pages apart (src/components/shell/usePageHeading.ts): the document's
// title follows the page's, and focus goes to the heading of each page after
// the first. A fresh module per test, so each starts as Tally loading does.
import { cleanup, render, screen } from "@testing-library/react";
import { useEffect, useRef } from "react";
import { beforeEach, expect, test, vi } from "vitest";

let AppShell: typeof import("../../src/components/shell/AppShell").AppShell;
let AuthPage: typeof import("../../src/components/shell/AuthPage").AuthPage;
let RouteNotFound: typeof import("../../src/components/shell/RouteStates").RouteNotFound;

beforeEach(async () => {
  cleanup();
  document.title = "Tally";
  vi.resetModules();
  ({ AppShell } = await import("../../src/components/shell/AppShell"));
  ({ AuthPage } = await import("../../src/components/shell/AuthPage"));
  ({ RouteNotFound } = await import("../../src/components/shell/RouteStates"));
});

const heading = () => screen.getByRole("heading", { level: 1 });

test("the title names the page and then Tally, and follows a card's name as it loads", () => {
  const { rerender } = render(<AppShell title="">x</AppShell>);
  expect(document.title).toBe("Tally");
  rerender(<AppShell title="Coles">x</AppShell>);
  expect(document.title).toBe("Coles · Tally");
  rerender(<AppShell title="Tally">x</AppShell>);
  expect(document.title).toBe("Tally");
});

test("signed-out pages and a wrong address are named too", () => {
  render(<AuthPage title="Join a wallet">x</AuthPage>).unmount();
  expect(document.title).toBe("Join a wallet · Tally");
  render(<AuthPage title="Set up Tally">x</AuthPage>).unmount();
  expect(document.title).toBe("Set up Tally");
  render(<RouteNotFound />);
  expect(document.title).toBe("Nothing here · Tally");
});

test("the first page leaves focus alone; the next takes it to its heading without scrolling", () => {
  const { rerender } = render(<AppShell title="Tally">x</AppShell>);
  expect(document.activeElement).toBe(document.body);
  const focus = vi.spyOn(HTMLElement.prototype, "focus");
  rerender(
    <AppShell key="coles" title="Coles">
      x
    </AppShell>
  );
  expect(document.activeElement).toBe(heading());
  expect(focus).toHaveBeenCalledWith({ preventScroll: true });
  focus.mockRestore();
});

test("a new title on the same page doesn't move focus", () => {
  render(<AppShell title="Tally">x</AppShell>).unmount();
  const page = (title: string) => (
    <AppShell title={title}>
      <button type="button">Archive</button>
    </AppShell>
  );
  const { rerender } = render(page("Coles"));
  screen.getByRole("button", { name: "Archive" }).focus();
  rerender(page("Coles Express"));
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Archive" }));
});

test("a page that puts focus somewhere itself keeps it there", () => {
  function Intro() {
    const intro = useRef<HTMLParagraphElement>(null);
    useEffect(() => intro.current?.focus(), []);
    return (
      <p ref={intro} tabIndex={-1}>
        Everyone in a wallet
      </p>
    );
  }
  render(<AppShell title="Tally">x</AppShell>).unmount();
  render(
    <AppShell title="Settings">
      <Intro />
    </AppShell>
  );
  expect(document.activeElement).toBe(screen.getByText("Everyone in a wallet"));
});

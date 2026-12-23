// The frame and the home screen's chrome as markup: the sync line's words for
// each state, the empty state, and the shell's bars, tabs and safe areas.
import { renderToString } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { AppShell } from "../../src/components/shell/AppShell";
import { EmptyState } from "../../src/components/shell/EmptyState";
import { SyncLine, syncLineCopy } from "../../src/components/shell/SyncLine";

const now = new Date("2027-03-12T05:00:00Z");
const twoHoursAgo = "2027-03-12T03:00:00Z";

describe("syncLineCopy", () => {
  test.each([
    [{ online: true, pending: 0, lastSyncedAt: now.toISOString() }, "Synced just now", "quiet"],
    [{ online: true, pending: 0, lastSyncedAt: twoHoursAgo }, "Synced 2 h ago", "quiet"],
    [{ online: true, pending: 0 }, "Not synced yet", "quiet"],
    [{ online: true, pending: 2 }, "Sending 2 changes…", "quiet"],
    [{ online: true, pending: 1 }, "Sending 1 change…", "quiet"],
    [{ online: false, pending: 0, lastSyncedAt: twoHoursAgo }, "Offline · last synced 2 h ago", "quiet"],
    [{ online: false, pending: 0 }, "Offline", "quiet"],
    [{ online: true, pending: 0, error: "offline" }, "Offline", "quiet"],
    [{ online: false, pending: 3, lastSyncedAt: twoHoursAgo }, "Offline · last synced 2 h ago · 3 waiting to send", "danger"],
    [{ online: true, pending: 0, error: "unreachable" }, "Can't reach Tally", "quiet"],
    [{ online: true, pending: 1, error: "unreachable" }, "Can't reach Tally · 1 waiting to send", "danger"],
    [{ online: true, pending: 0, error: "signed-out" }, "Sign in to sync", "quiet"],
    [{ online: false, pending: 2, error: "signed-out" }, "Sign in to sync · 2 waiting to send", "danger"],
    [{ online: true, pending: 1, unsaved: true }, "Sending 1 change… · keep Tally open", "danger"],
    [{ online: true, pending: 1, unsaved: true, error: "unreachable" }, "Can't reach Tally · 1 waiting to send · keep Tally open", "danger"],
  ] as const)("%j reads %j (%s)", (state, words, tone) => {
    expect(syncLineCopy(state, now)).toEqual({ text: words, tone });
  });

  test("the error colour appears only when something is waiting and can't go", () => {
    const quiet = renderToString(<SyncLine online pending={0} lastSyncedAt={twoHoursAgo} now={now} />);
    const stuck = renderToString(<SyncLine online={false} pending={1} now={now} />);
    expect(quiet).toContain("text-fg-subtle");
    expect(quiet).not.toContain("text-fg-danger");
    expect(stuck).toContain("text-fg-danger");
    expect(quiet).toContain('role="status"');
  });
});

describe("EmptyState", () => {
  test("icon, title, body and action, in that order", () => {
    const html = renderToString(
      <EmptyState
        icon={<svg aria-hidden="true" />}
        title="No cards yet"
        body="Add one to see its balance here."
        action={<button type="button">Add your first card</button>}
      />
    );
    const order = ["<svg", "<h2", "Add one to see", "Add your first card"].map((part) => html.indexOf(part));
    expect(order.every((at) => at >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  test("leaves out what it isn't given", () => {
    const html = renderToString(<EmptyState title="Nothing here" />);
    expect(html).toContain("Nothing here");
    expect(html).not.toContain("<button");
    expect(html).not.toContain("<p");
  });
});

describe("AppShell", () => {
  const page = (props: Partial<Parameters<typeof AppShell>[0]> = {}) =>
    renderToString(
      <AppShell title="Cards" current="cards" {...props}>
        <p>content</p>
      </AppShell>
    );

  test("the title is the page's h1, and the content sits in main", () => {
    const html = page();
    expect(html).toMatch(/<h1[^>]*>Cards<\/h1>/);
    expect(html).toMatch(/<main[^>]*><p>content<\/p><\/main>/);
  });

  test("the bottom nav has the three places, the current one marked", () => {
    const html = page({ current: "activity" });
    expect(html).toContain('aria-label="Main"');
    expect(html).toMatch(/<a href="\/"[^>]*>.*Cards<\/a>/);
    expect(html).toMatch(/<a href="\/activity"[^>]*aria-current="page"/);
    expect(html).toMatch(/<a href="\/settings"/);
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
  });

  test("no tab is current on a page that isn't one of the three", () => {
    expect(page({ current: undefined })).not.toContain("aria-current");
  });

  test("back is a 44px control named Back: a link or a button", () => {
    expect(page({ back: { href: "/" } })).toMatch(/<a href="\/" aria-label="Back" class="[^"]*size-11/);
    expect(page({ back: { onBack: () => {} } })).toMatch(/<button type="button" aria-label="Back" class="[^"]*size-11/);
    expect(page()).not.toContain('aria-label="Back"');
  });

  test("a page a step in has no tabs, and gives their room to its own action", () => {
    const html = page({ back: { href: "/" }, actionBar: <button type="button">Log spend</button> });
    expect(html).not.toContain('aria-label="Main"');
    expect(html).toContain("Log spend");
    expect(html).toContain("[--nav-height:0px]");
  });

  test("both ends pad into the safe areas", () => {
    for (const html of [page(), page({ back: { href: "/" }, actionBar: "x" })]) {
      expect(html).toContain("pt-[env(safe-area-inset-top)]");
      expect(html).toMatch(/pb-\[(max\(0\.75rem,)?env\(safe-area-inset-bottom\)/);
    }
  });

  test("a card's page is headed by the card, title and all", () => {
    const html = page({ title: "Myer", back: { href: "/" }, tone: { "data-tone": 3, className: "card-tone" }, hero: <p>$50.00</p> });
    expect(html).toMatch(/<div data-tone="3" class="[^"]*card-tone.*<h1[^>]*>Myer<\/h1>.*\$50\.00.*<main/);
  });
});

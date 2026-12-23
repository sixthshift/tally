// The card's display pieces as markup: the balance, its state badge, a list
// row, and the history. Checked as rendered HTML, the way e2e and a screen
// reader will meet them.
import { ComponentsProvider } from "@sixthshift/design-system/components";
import type { ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, test } from "vitest";
import type { HistoryRow } from "../../src/client/store/view";
import { BalanceText } from "../../src/components/card/BalanceText";
import { CardRow } from "../../src/components/card/CardRow";
import { entryToastTitle } from "../../src/components/card/entryToast";
import { auditText, departureText, HistoryList } from "../../src/components/card/HistoryList";
import { StatusBadge, statusBadgeCopy } from "../../src/components/card/StatusBadge";
import { cardTone, TONES, toneOf } from "../../src/components/card/tone";
import type { AuditView } from "../../src/domain/sync";
import { expiryText } from "../../src/routes/cards/card/components/CardFace";

/** Visible text, tags stripped, whitespace collapsed. */
const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ")
    .trim();

describe("BalanceText", () => {
  test("large and small: tabular figures on one line, in the colour of the card they're on", () => {
    for (const size of ["large", "small"] as const) {
      const html = renderToString(<BalanceText cents={-1240} size={size} />);
      expect(text(html)).toBe("−$12.40");
      expect(html).toContain("tabular-nums");
      expect(html).toContain("whitespace-nowrap");
      expect(html).not.toMatch(/text-fg-/);
    }
  });

  test("sized to its length so enlarged text can't cut it", () => {
    // Nine characters of 0.65em each.
    expect(renderToString(<BalanceText cents={123450} />)).toContain("font-size:min(var(--text-6xl), calc(100cqi / 5.9))");
    expect(renderToString(<BalanceText cents={123450} size="small" fit />)).toContain("font-size:min(var(--amount-size, var(--text-lg)), calc(100cqi / 5.9))");
  });
});

describe("a card's tone", () => {
  test("is the shop's, however its name is typed, and always one there is a colour for", () => {
    expect(toneOf(" myer ")).toBe(toneOf("Myer"));
    const tones = ["Woolworths", "Coles", "Myer", "Bunnings", "Dan Murphy's", "JB Hi-Fi", "Hoyts", "Kmart", "カフェ", ""].map(toneOf);
    expect(tones.every((tone) => Number.isInteger(tone) && tone >= 0 && tone < TONES)).toBe(true);
    expect(new Set(tones).size).toBeGreaterThan(3);
  });

  test("goes when nobody can spend the card", () => {
    expect((["active", "expiring", "empty", "expired", "archived"] as const).map((status) => cardTone("Myer", status)["data-tone"])).toEqual([
      toneOf("Myer"),
      toneOf("Myer"),
      "spent",
      "spent",
      "spent",
    ]);
  });
});

describe("StatusBadge", () => {
  test.each([
    ["expiring", 12, "warning", "12 days left"],
    ["expiring", 1, "warning", "1 day left"],
    ["expiring", 0, "warning", "Expires today"],
    ["expired", undefined, "danger", "Expired"],
    ["empty", undefined, "neutral", "Used up"],
    ["archived", undefined, "neutral", "Archived"],
  ] as const)("%s (%s days) is %s, %j", (status, days, intent, label) => {
    expect(statusBadgeCopy(status, days)).toMatchObject({ intent, text: label });
  });

  test("an active card has no badge", () => {
    expect(statusBadgeCopy("active")).toBeNull();
    expect(renderToString(<StatusBadge status="active" />)).toBe("");
  });

  test("days to expiry are spoken with their subject", () => {
    const html = renderToString(<StatusBadge status="expiring" daysToExpiry={12} />);
    expect(html).toContain('data-intent="warning"');
    expect(html).toMatch(/class="sr-only">Expires in 12 days</);
    expect(html).toMatch(/aria-hidden="true">12 days left</);
  });
});

describe("CardRow", () => {
  const card = { merchant: "Westfield", label: "Birthday from Mum", balanceCents: 3760, status: "expiring", daysToExpiry: 12 } as const;

  test("with href, the whole row is one link holding everything", () => {
    const html = renderToString(<CardRow {...card} href="/cards/abc" />);
    expect(html.startsWith('<a href="/cards/abc"')).toBe(true);
    expect(html.match(/<a /g)).toHaveLength(1);
    expect(html).not.toContain("<button");
    expect(text(html)).toBe("Westfield Birthday from Mum $37.60 Expires in 12 days 12 days left");
    expect(html).toContain("min-h-19");
    // A link may hold only phrasing content.
    expect(html).not.toMatch(/<(div|p|section)[\s>]/);
  });

  test("the wallet's name shows only when given", () => {
    expect(text(renderToString(<CardRow {...card} href="/x" walletName="Household" />))).toContain("Household");
    expect(renderToString(<CardRow {...card} href="/x" />)).not.toContain("Household");
  });

  test("a negative balance is said in words", () => {
    expect(text(renderToString(<CardRow merchant="Myer" balanceCents={-500} status="active" href="/x" />))).toBe("Myer −$5.00 Check balance");
  });

  test("links go through the app's registered link component", () => {
    function RouterLink({ href, className, children }: { href: string; className?: string; children: ReactNode }) {
      return (
        <a href={href} className={className} data-router-link="">
          {children}
        </a>
      );
    }
    const html = renderToString(
      <ComponentsProvider components={{ Link: RouterLink }}>
        <CardRow {...card} href="/cards/abc" />
      </ComponentsProvider>
    );
    expect(html).toContain('data-router-link=""');
  });
});

describe("HistoryList", () => {
  const now = new Date("2027-03-12T05:00:00Z");
  const row = (over: Partial<HistoryRow> & Pick<HistoryRow, "id" | "kind" | "amountCents" | "occurredAt">): HistoryRow => ({
    cardId: "c1",
    refEntryId: null,
    note: null,
    createdBy: "sam",
    createdByName: "Sam",
    voided: false,
    balanceAfterCents: 0,
    gapCents: null,
    starting: false,
    pending: false,
    ...over,
  });
  const rows: HistoryRow[] = [
    row({ id: "e1", kind: "check", amountCents: 5000, occurredAt: "2027-03-10T01:00:00Z" }),
    row({ id: "e2", kind: "spend", amountCents: 1240, occurredAt: "2027-03-12T03:00:00Z", note: "Coffee", createdBy: "me", createdByName: "Me" }),
    row({ id: "e3", kind: "topup", amountCents: 2000, occurredAt: "2027-03-12T04:00:00Z" }),
    row({ id: "e4", kind: "spend", amountCents: 999, occurredAt: "2027-03-12T04:30:00Z", createdByName: "Alex", voided: true, voidedBy: "Alex" }),
    row({ id: "e5", kind: "void", amountCents: 0, occurredAt: "2027-03-12T04:31:00Z", refEntryId: "e4", createdByName: "Alex" }),
  ];
  const audits: AuditView[] = [{ id: "a1", cardId: "c1", userId: "sam", userName: "Sam", action: "reveal_pin", at: "2027-03-12T03:00:00Z" }];
  const html = renderToString(<HistoryList rows={rows} audits={audits} meId="me" now={now} />);
  const lines = html.split("</li>").slice(0, -1).map(text);

  test("newest first, whatever order they came in, with voids folded into what they undid", () => {
    expect(lines.map((line) => line.split(" ")[0])).toEqual(["Spend", "Top", "Spend", "PIN", "Balance"]);
  });

  test("each entry shows its signed amount, who and when; your own say You", () => {
    expect(lines[1]).toBe("Top up Sam · 1 h ago +$20.00");
    expect(lines[2]).toBe("Spend You · 2 h ago Coffee −$12.40");
    expect(lines[4]).toContain("$50.00");
  });

  test("an undone entry is struck through and says who undid it", () => {
    expect(html).toMatch(/<del>Spend<\/del>/);
    expect(html).toMatch(/<del>−\$9\.99<\/del>/);
    expect(lines[0]).toContain("Undone by Alex");
  });

  test("a check says what it found, under who and when; the same, or nothing to compare with, adds nothing", () => {
    const line = (gapCents: number | null, over: Partial<HistoryRow> = {}, currency?: string) =>
      text(
        renderToString(
          <HistoryList
            rows={[row({ id: "g", kind: "check", amountCents: 2500, occurredAt: "2027-03-12T03:00:00Z", gapCents, ...over })]}
            now={now}
            currency={currency}
          />
        )
      );
    expect(line(-1260)).toBe("Balance check Sam · 2 h ago $12.60 less than expected · already counted $25.00");
    expect(line(2000)).toBe("Balance check Sam · 2 h ago $20.00 more than expected · already counted $25.00");
    expect(line(-1260, {}, "NZD")).toContain("NZD 12.60 less than expected");
    expect(line(0)).toBe("Balance check Sam · 2 h ago $25.00");
    expect(line(null)).toBe("Balance check Sam · 2 h ago $25.00");
  });

  test("a card's first check is its starting balance, and its Undo says so", () => {
    const first = row({ id: "s", kind: "check", amountCents: 5000, occurredAt: "2027-03-12T03:00:00Z", starting: true });
    const html = renderToString(<HistoryList rows={[first]} now={now} onUndo={() => {}} />);
    expect(text(html)).toContain("Starting balance Sam");
    expect(html).toContain('aria-label="Undo starting balance of $50.00"');
  });

  test("an entry not yet sent says so", () => {
    const one = renderToString(
      <HistoryList rows={[row({ id: "p", kind: "spend", amountCents: 100, occurredAt: now.toISOString(), pending: true })]} now={now} />
    );
    expect(text(one)).toContain("Sam · just now · Waiting to send");
  });

  test("you are You everywhere: your entries, your undos, your PIN reveals", () => {
    const mine = renderToString(
      <HistoryList
        rows={[row({ id: "u", kind: "spend", amountCents: 500, occurredAt: "2027-03-12T04:00:00Z", voided: true, voidedBy: "Me", voidedById: "me" })]}
        audits={[{ id: "a", cardId: "c1", userId: "me", userName: "Me", action: "reveal_pin", at: "2027-03-12T03:00:00Z" }]}
        meId="me"
        now={now}
      />
    );
    expect(text(mine)).toContain("Undone by You");
    expect(text(mine)).toContain("PIN revealed by You");
    expect(text(mine)).not.toMatch(/\bMe\b|\byou\b/);
  });

  test("with onUndo, every entry not already undone offers a 44px Undo; signed out, they're off", () => {
    const withUndo = renderToString(<HistoryList rows={rows} meId="me" now={now} onUndo={() => {}} />);
    const buttons = withUndo.match(/<button[^>]*>Undo<\/button>/g) ?? [];
    // e1 check, e2 spend, e3 top up: three; e4 is undone already, and e5 (its void) isn't a line.
    expect(buttons).toHaveLength(3);
    expect(withUndo).toContain('aria-label="Undo spend of −$12.40"');
    for (const button of buttons) expect(button).toContain("min-h-11");
    expect(renderToString(<HistoryList rows={rows} now={now} />)).not.toContain(">Undo<");
    const off = renderToString(<HistoryList rows={rows} now={now} onUndo={() => {}} undoDisabled />);
    expect(off.match(/<button[^>]*disabled=""[^>]*>Undo<\/button>/g)).toHaveLength(3);
  });

  test("audit lines read as sentences, refusals included", () => {
    expect(lines[3]).toBe("PIN revealed by Sam · 2 h ago");
    expect(auditText({ action: "reveal_pin_refused" }, "Sam")).toBe("PIN reveal refused for Sam: too many tries");
    expect(auditText({ action: "move_card" }, "Sam")).toBe("Moved here by Sam");
    expect(auditText({ action: "restore_card" }, "Sam")).toBe("Restored by Sam");
  });

  test("times are machine-readable with the full date on hover", () => {
    expect(html).toContain('<time dateTime="2027-03-12T04:00:00Z" title="');
  });

  test("on the Activity page the card leads, then what was done", () => {
    const one = renderToString(
      <HistoryList
        rows={[row({ id: "x", kind: "spend", amountCents: 100, occurredAt: now.toISOString() })]}
        cardOf={() => ({ merchant: "Coffee Club", currency: "AUD" })}
        now={now}
      />
    );
    expect(text(one)).toContain("Coffee Club Spend · Sam · just now");
  });

  test("an empty history says so", () => {
    expect(text(renderToString(<HistoryList rows={[]} />))).toBe("Nothing logged yet.");
  });
});

test("the entry toast reads as spec §3.3 writes it", () => {
  expect(entryToastTitle(-1240, 3760)).toBe("−$12.40 · $37.60 left");
  expect(entryToastTitle(2000, 5760)).toBe("+$20.00 · $57.60 left");
});

describe("expiryText (spec §3.4)", () => {
  test.each<[number, string]>([
    [-1, "Expired 23 Oct 2026"],
    [0, "Expires today"],
    [1, "Expires 25 Oct 2026"],
    [40, "Expires 25 Oct 2026"],
  ])("%i days", (daysToExpiry, words) => {
    // The date is the card's own; daysToExpiry is worked out from it elsewhere.
    const expiresOn = daysToExpiry < 0 ? "2026-10-23" : "2026-10-25";
    expect(expiryText({ expiresOn, noExpiry: false, daysToExpiry })).toBe(words);
  });

  test("without a date it says which: a person said it never expires, or nobody recorded it", () => {
    expect(expiryText({ expiresOn: null, noExpiry: true, daysToExpiry: null })).toBe("No expiry");
    expect(expiryText({ expiresOn: null, noExpiry: false, daysToExpiry: null })).toBe("Expiry not recorded");
  });
});

test("a departed card's line says who and what, 'You' for your own, in its place by time", () => {
  expect(departureText({ action: "move_card", name: "Myer (Birthday)" }, "Ann")).toBe("Ann moved Myer (Birthday) to a wallet you're not in");
  const at = (hour: number) => `2027-03-12T0${hour}:00:00Z`;
  const html = renderToString(
    <HistoryList
      rows={[]}
      departures={[
        { id: "1", action: "delete_card", name: "Coles", userId: "me", userName: "Me", at: at(1) },
        { id: "2", action: "delete_card", name: "Myer (Birthday)", userId: "ann", userName: "Ann", at: at(2) },
      ]}
      meId="me"
      now={new Date(at(4))}
    />
  ).replace(/<!-- -->/g, "");
  const lines = [...html.matchAll(/<li[^>]*>(.*?)<\/li>/g)].map((m) => m[1]!.replace(/<[^>]+>/g, ""));
  expect(lines).toEqual(["Ann deleted Myer (Birthday) · 2 h ago", "You deleted Coles · 3 h ago"]);
});

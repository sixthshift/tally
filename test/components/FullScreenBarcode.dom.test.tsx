// Full-screen mode at the register: it takes focus and keeps it, closes only on
// Close or Escape, and gives focus back to the barcode that opened it.
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { expect, test, vi } from "vitest";
import { Barcode } from "../../src/components/barcode/Barcode";
import { FullScreenBarcode } from "../../src/components/barcode/FullScreenBarcode";

function CardPage() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Barcode format="code128" value="6280123456789012" onExpand={() => setOpen(true)} />
      <FullScreenBarcode open={open} onClose={() => setOpen(false)} format="code128" value="6280123456789012" merchant="Westfield" balanceCents={5000}>
        <button type="button">Log spend</button>
      </FullScreenBarcode>
    </>
  );
}

test("opens over the page, white, with the number grouped and the brightness hint", async () => {
  const user = userEvent.setup();
  render(<CardPage />);
  await user.click(screen.getByRole("button", { name: "Show barcode full screen" }));
  const dialog = screen.getByRole("dialog", { name: "Westfield barcode" });
  expect(dialog.getAttribute("aria-modal")).toBe("true");
  expect(dialog.className).toContain("bg-white");
  expect(dialog.className).toContain("fixed inset-0");
  expect(dialog.textContent).toContain("6280 1234 5678 9012");
  expect(dialog.textContent).toContain("Turn your screen brightness up");
  expect(screen.getAllByRole("img", { name: "Code 128 barcode for 6280 1234 5678 9012" })).toHaveLength(2);
  expect(document.body.style.overflow).toBe("hidden");
});

test("shows the balance", async () => {
  const user = userEvent.setup();
  render(<CardPage />);
  await user.click(screen.getByRole("button", { name: "Show barcode full screen" }));
  expect(screen.getByRole("dialog").textContent).toContain("Balance $50.00");
});

test("focus moves to Close, and Tab reaches every control without leaving", async () => {
  const user = userEvent.setup();
  render(<CardPage />);
  await user.click(screen.getByRole("button", { name: "Show barcode full screen" }));
  const close = screen.getByRole("button", { name: "Close" });
  const action = screen.getByRole("button", { name: "Log spend" });
  expect(document.activeElement).toBe(close);
  await user.tab();
  expect(document.activeElement).toBe(action);
  await user.tab();
  expect(document.activeElement).toBe(close);
  await user.tab({ shift: true });
  expect(document.activeElement).toBe(action);
});

test("a tap that misses a button doesn't close it; Close does, and focus returns to the barcode", async () => {
  const user = userEvent.setup();
  render(<CardPage />);
  const opener = screen.getByRole("button", { name: "Show barcode full screen" });
  await user.click(opener);
  await user.click(screen.getByText("Westfield"));
  await user.click(screen.getByRole("dialog"));
  expect(screen.getByRole("dialog")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Close" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(document.activeElement).toBe(opener);
  expect(document.body.style.overflow).toBe("");
});

test("Escape closes it", async () => {
  const user = userEvent.setup();
  render(<CardPage />);
  await user.click(screen.getByRole("button", { name: "Show barcode full screen" }));
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("the Close button closes it once", async () => {
  const user = userEvent.setup();
  const onClose = vi.fn();
  render(<FullScreenBarcode open onClose={onClose} format="qr" value="hello" balanceCents={0} />);
  await user.click(screen.getByRole("button", { name: "Close" }));
  expect(onClose).toHaveBeenCalledTimes(1);
});

test("a number the format can't hold says why instead of drawing", () => {
  render(<FullScreenBarcode open onClose={() => {}} format="ean13" value="12ab" balanceCents={0} />);
  expect(screen.getByRole("dialog", { name: "Barcode" }).textContent).toContain("digits only");
  expect(screen.queryByRole("img")).toBeNull();
});

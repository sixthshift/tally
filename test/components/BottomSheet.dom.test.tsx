// The spend sheet as a bottom sheet (src/components/ui/BottomSheet.tsx):
// modal, focus on the amount rather than Close, the page behind inert,
// Tab kept inside, Escape and Close both cancel, and focus back on the opener.
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { expect, test, vi } from "vitest";
import { SpendSheet } from "../../src/components/card/SpendSheet";
import { EXIT_MS } from "../../src/components/ui/BottomSheet";

function Page({ onCancel = () => {} }: { onCancel?: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Log spend
      </button>
      <a href="/elsewhere">Behind</a>
      <SpendSheet
        open={open}
        kind="spend"
        balanceCents={5000}
        onSave={() => setOpen(false)}
        onCancel={() => {
          onCancel();
          setOpen(false);
        }}
      />
    </>
  );
}

async function opened(onCancel?: () => void) {
  const user = userEvent.setup();
  const { container } = render(<Page onCancel={onCancel} />);
  await user.click(screen.getByRole("button", { name: "Log spend" }));
  return { user, container };
}

test("opens as a modal dialog with focus on the amount, not on Close", async () => {
  await opened();
  const dialog = screen.getByRole("dialog", { name: "Log spend" });
  expect(dialog.getAttribute("aria-modal")).toBe("true");
  expect(document.activeElement).toBe(screen.getByLabelText("Amount"));
  expect(document.activeElement).not.toBe(screen.getByRole("button", { name: "Close" }));
});

test("Close is a 44px target", async () => {
  await opened();
  expect(screen.getByRole("button", { name: "Close" }).className).toMatch(/\bsize-11\b/);
});

test("the page behind is inert while it's open, and live again after", async () => {
  const { container, user } = await opened();
  expect(container.hasAttribute("inert")).toBe(true);
  await user.keyboard("{Escape}");
  expect(container.hasAttribute("inert")).toBe(false);
});

test("Tab and Shift+Tab stay inside the sheet", async () => {
  const { user } = await opened();
  const dialog = screen.getByRole("dialog");
  for (let i = 0; i < 25; i++) {
    await user.tab();
    expect(dialog.contains(document.activeElement), `tab ${i}`).toBe(true);
  }
  for (let i = 0; i < 5; i++) {
    await user.tab({ shift: true });
    expect(dialog.contains(document.activeElement)).toBe(true);
  }
});

test("Escape and Close each cancel, and focus returns to the button that opened it", async () => {
  const onCancel = vi.fn();
  const { user } = await opened(onCancel);
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Log spend" }));
  await user.click(screen.getByRole("button", { name: "Log spend" }));
  await user.click(screen.getByRole("button", { name: "Close" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(onCancel).toHaveBeenCalledTimes(2);
});

test("while busy, Escape doesn't throw the sheet away", () => {
  const onCancel = vi.fn();
  render(<SpendSheet open kind="spend" busy onSave={() => {}} onCancel={onCancel} />);
  act(() => {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  });
  expect(onCancel).not.toHaveBeenCalled();
});

test("for a moment after it closes, a late tap lands on a shield, not on the page behind; then the layer goes", async () => {
  const { user } = await opened();
  await user.click(screen.getByRole("button", { name: "5" }));
  await user.click(screen.getByRole("button", { name: "Save" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  const shield = document.querySelector("[data-bottom-sheet-shield]");
  expect(shield).not.toBeNull();
  // The leaving sheet takes no presses and no focus.
  expect(document.querySelector("[data-bottom-sheet-layer] [inert]")).not.toBeNull();
  await waitFor(() => expect(document.querySelector("[data-bottom-sheet-layer]")).toBeNull(), { timeout: EXIT_MS * 4 });
});

test("Enter pressed twice, or held, saves without pressing the button focus goes back to", async () => {
  const { user } = await opened();
  await user.keyboard("5{Enter}");
  expect(screen.queryByRole("dialog")).toBeNull();
  const opener = screen.getByRole("button", { name: "Log spend" });
  expect(document.activeElement).toBe(opener);
  await user.keyboard("{Enter}");
  expect(screen.queryByRole("dialog")).toBeNull();
  // Still held once the sheet has gone: the key repeats.
  await waitFor(() => expect(document.querySelector("[data-bottom-sheet-layer]")).toBeNull(), { timeout: EXIT_MS * 4 });
  expect(fireEvent.keyDown(opener, { key: "Enter", repeat: true })).toBe(false);
  await user.keyboard("{Enter}");
  expect(screen.getByRole("dialog", { name: "Log spend" })).toBeTruthy();
});

test("Enter straight after Escape opens it again: only the Enter that saved is guarded", async () => {
  const { user } = await opened();
  await user.keyboard("{Escape}{Enter}");
  expect(screen.getByRole("dialog", { name: "Log spend" })).toBeTruthy();
});

// The toast after a save: its words, its Undo, and that Undo can't fire twice.
import { OverlayProvider } from "@sixthshift/design-system/overlay";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { showEntryNotice, showEntryToast } from "../../src/components/card/entryToast";

test("shows the change and what's left, and Undo calls back once", async () => {
  const user = userEvent.setup();
  const onUndo = vi.fn();
  render(<OverlayProvider>{null}</OverlayProvider>);
  act(() => {
    showEntryToast({ saved: true, deltaCents: -1240, balanceCents: 3760, onUndo });
  });
  expect(screen.getByText("−$12.40 · $37.60 left")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Undo" }));
  expect(onUndo).toHaveBeenCalledTimes(1);
});

test("a new entry toast replaces the one before it rather than stacking", async () => {
  render(<OverlayProvider>{null}</OverlayProvider>);
  act(() => {
    showEntryToast({ saved: true, deltaCents: -300, balanceCents: 4700, onUndo: () => {} });
    showEntryToast({ saved: true, deltaCents: -400, balanceCents: 4300, onUndo: () => {} });
    showEntryToast({ saved: true, deltaCents: -500, balanceCents: 3800, onUndo: () => {} });
  });
  await waitFor(() => expect(screen.getAllByRole("button", { name: "Undo" })).toHaveLength(1));
  expect(screen.getByText("−$5.00 · $38.00 left")).toBeTruthy();
  expect(screen.queryByText("−$3.00 · $47.00 left")).toBeNull();
  act(() => {
    showEntryNotice("Spend undone · $43.00 left", true);
  });
  await waitFor(() => expect(screen.queryAllByRole("button", { name: "Undo" })).toHaveLength(0));
  expect(screen.getByText("Spend undone · $43.00 left")).toBeTruthy();
});

// The spend sheet as used at the register: open, type, save. And its siblings,
// Top up and Check balance, which differ in words and in what they allow.
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { SpendSheet, type SpendSheetProps } from "../../src/components/card/SpendSheet";

function setup(props: Partial<SpendSheetProps> = {}) {
  const onSave = vi.fn();
  const onCancel = vi.fn();
  const all: SpendSheetProps = { open: true, kind: "spend", onSave, onCancel, balanceCents: 5000, ...props };
  const view = render(<SpendSheet {...all} />);
  return { user: userEvent.setup(), onSave, onCancel, all, ...view };
}

const key = (name: string) => screen.getByRole("button", { name });
const save = () => screen.getByRole("button", { name: "Save" });

test("titles itself by kind", () => {
  const { rerender, all } = setup();
  expect(screen.getByRole("dialog", { name: /Log spend/ })).toBeTruthy();
  rerender(<SpendSheet {...all} kind="topup" />);
  expect(screen.getByRole("heading", { name: "Top up" })).toBeTruthy();
  rerender(<SpendSheet {...all} kind="check" />);
  expect(screen.getByRole("heading", { name: "Check balance" })).toBeTruthy();
});

test("typing an amount and a note saves them as cents", async () => {
  const { user, onSave } = setup();
  expect(save()).toBeDisabled();
  for (const name of ["1", "2", "Decimal point", "4"]) await user.click(key(name));
  await user.type(screen.getByLabelText(/Note/), "  Coffee  ");
  expect(save()).toBeEnabled();
  await user.click(save());
  expect(onSave).toHaveBeenCalledWith({ amountCents: 1240, note: "Coffee" });
});

test("an empty note is left out", async () => {
  const { user, onSave } = setup();
  await user.click(key("5"));
  await user.click(save());
  expect(onSave).toHaveBeenCalledWith({ amountCents: 500 });
});

test("Enter in the note saves", async () => {
  const { user, onSave } = setup();
  await user.click(key("3"));
  await user.type(screen.getByLabelText(/Note/), "Lunch{Enter}");
  expect(onSave).toHaveBeenCalledWith({ amountCents: 300, note: "Lunch" });
});

test("Enter saves the typed amount once, without reaching for Save", async () => {
  const { user, onSave } = setup();
  await user.keyboard("12.4{Enter}");
  expect(onSave.mock.calls).toEqual([[{ amountCents: 1240 }]]);
});

test("Enter saves nothing while there's no amount to save, or one is being saved", async () => {
  const { user, onSave, rerender, all } = setup();
  await user.keyboard("{Enter}");
  await user.keyboard("0{Enter}");
  expect(onSave).not.toHaveBeenCalled();
  await user.keyboard("5");
  rerender(<SpendSheet {...all} busy />);
  await user.keyboard("{Enter}");
  expect(onSave).not.toHaveBeenCalled();
});

test("Enter on a button is that button's: a key types, Cancel cancels, and neither saves", async () => {
  const { user, onSave, onCancel } = setup();
  await user.keyboard("5");
  key("1").focus();
  await user.keyboard("{Enter}");
  expect(screen.getByLabelText("Amount").textContent).toBe("$51");
  screen.getByRole("button", { name: "Cancel" }).focus();
  await user.keyboard("{Enter}");
  expect(onCancel).toHaveBeenCalledTimes(1);
  expect(onSave).not.toHaveBeenCalled();
});

test("Enter after clicking a key with a mouse saves what was typed, once, instead of typing the key again", async () => {
  const { user, onSave } = setup();
  await user.click(key("1"));
  await user.click(key("2"));
  // Focus is still on the 2, as a browser leaves it.
  expect(key("2")).toHaveFocus();
  await user.keyboard("{Enter}");
  expect(onSave.mock.calls).toEqual([[{ amountCents: 1200 }]]);
  expect(screen.getByLabelText("Amount").textContent).toBe("$12");
});

test("after a mouse click on a key, a held Enter or one with a modifier neither saves nor types", async () => {
  const { user, onSave } = setup();
  await user.click(key("5"));
  // False means its default, pressing the button, was prevented.
  expect(fireEvent.keyDown(key("5"), { key: "Enter", repeat: true })).toBe(false);
  expect(fireEvent.keyDown(key("5"), { key: "Enter", metaKey: true })).toBe(false);
  expect(onSave).not.toHaveBeenCalled();
  expect(screen.getByLabelText("Amount").textContent).toBe("$5");
});

test("a key reached with the keyboard types on Enter and Space, even one the mouse clicked before", async () => {
  const { user, onSave } = setup();
  await user.click(key("2"));
  await user.tab();
  expect(key("3")).toHaveFocus();
  await user.keyboard("{Enter}");
  await user.tab({ shift: true });
  expect(key("2")).toHaveFocus();
  await user.keyboard("{Enter}");
  await user.keyboard(" ");
  expect(screen.getByLabelText("Amount").textContent).toBe("$2,322");
  expect(onSave).not.toHaveBeenCalled();
});

test("Enter on Save saves once", async () => {
  const { user, onSave } = setup();
  await user.keyboard("5");
  save().focus();
  await user.keyboard("{Enter}");
  expect(onSave).toHaveBeenCalledTimes(1);
});

test("a held Enter, or one with a modifier, doesn't save", async () => {
  const { onSave, user } = setup();
  await user.keyboard("5");
  const amount = screen.getByLabelText("Amount");
  fireEvent.keyDown(amount, { key: "Enter", repeat: true });
  fireEvent.keyDown(amount, { key: "Enter", metaKey: true });
  expect(onSave).not.toHaveBeenCalled();
});

test("Whole balance fills in the card's balance, for a spend only", async () => {
  const { user, onSave, rerender, all } = setup({ balanceCents: 3760 });
  await user.click(key("Whole balance"));
  expect(screen.getByLabelText("Amount").textContent).toBe("$37.60");
  await user.click(save());
  expect(onSave).toHaveBeenCalledWith({ amountCents: 3760 });

  rerender(<SpendSheet {...all} kind="topup" />);
  expect(screen.queryByRole("button", { name: "Whole balance" })).toBeNull();
});

test("clicking Whole balance moves focus to the amount, so Enter saves and never presses it again", async () => {
  const { user, onSave } = setup({ balanceCents: 5000 });
  await user.click(key("Whole balance"));
  expect(screen.getByLabelText("Amount")).toHaveFocus();
  await user.keyboard("{Backspace}{Backspace}12.4{Enter}");
  expect(onSave).toHaveBeenCalledExactlyOnceWith({ amountCents: 1240 });
});

test("from the keyboard, Whole balance keeps focus, and fills in the balance without saving", async () => {
  const { user, onSave } = setup({ balanceCents: 5000 });
  for (const press of ["{Enter}", " "]) {
    key("Whole balance").focus();
    await user.keyboard(press);
    expect(screen.getByLabelText("Amount").textContent).toBe("$50");
    expect(key("Whole balance")).toHaveFocus();
    await user.keyboard("{Backspace}");
  }
  expect(onSave).not.toHaveBeenCalled();
});

test("no Whole balance when there's nothing left", () => {
  setup({ balanceCents: 0 });
  expect(screen.queryByRole("button", { name: "Whole balance" })).toBeNull();
});

test("a spend of zero can't be saved, but a balance check of zero can", async () => {
  const { user, onSave, unmount } = setup();
  await user.click(key("0"));
  expect(save()).toBeDisabled();
  unmount();

  const check = setup({ kind: "check" });
  await check.user.click(key("0"));
  expect(save()).toBeEnabled();
  await check.user.click(save());
  expect(check.onSave).toHaveBeenCalledWith({ amountCents: 0 });
  expect(onSave).not.toHaveBeenCalled();
});

test("Cancel and Escape both cancel, without saving", async () => {
  const { user, onSave, onCancel } = setup();
  await user.click(key("5"));
  await user.click(screen.getByRole("button", { name: "Cancel" }));
  expect(onCancel).toHaveBeenCalledTimes(1);
  await user.keyboard("{Escape}");
  expect(onCancel).toHaveBeenCalledTimes(2);
  expect(onSave).not.toHaveBeenCalled();
});

test("each opening starts empty", async () => {
  const { user, rerender, all } = setup();
  await user.click(key("9"));
  expect(screen.getByLabelText("Amount").textContent).toBe("$9");
  rerender(<SpendSheet {...all} open={false} />);
  rerender(<SpendSheet {...all} open />);
  expect(screen.getByLabelText("Amount").textContent).toBe("$0");
});

test("while busy nothing can be pressed twice", () => {
  setup({ busy: true });
  expect(save()).toBeDisabled();
  expect(key("5")).toBeDisabled();
  expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
});

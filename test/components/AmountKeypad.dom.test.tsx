// Typing an amount on the keypad: by tapping keys, by a laptop's keyboard, and
// what happens when a key is refused.
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { expect, test } from "vitest";
import { AmountKeypad } from "../../src/components/card/AmountKeypad";

function Harness() {
  const [value, setValue] = useState("");
  return (
    <>
      <AmountKeypad value={value} onChange={setValue} />
      <input aria-label="Note" />
    </>
  );
}

const amount = () => screen.getByLabelText("Amount").textContent;
const key = (name: string) => screen.getByRole("button", { name });

test("every key has an accessible name and a 56px target", () => {
  render(<Harness />);
  for (const name of ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "Decimal point", "Delete last digit"]) {
    expect(key(name).className).toContain("h-14");
  }
  expect(screen.getByRole("group", { name: "Keypad" })).toBeTruthy();
});

test("tapping keys shows the amount as it's typed", async () => {
  const user = userEvent.setup();
  render(<Harness />);
  expect(amount()).toBe("$0");
  await user.click(key("1"));
  await user.click(key("2"));
  await user.click(key("Decimal point"));
  await user.click(key("4"));
  expect(amount()).toBe("$12.4");
  await user.click(key("Delete last digit"));
  await user.click(key("Delete last digit"));
  expect(amount()).toBe("$12");
});

test("a third decimal place is refused, with the reason shown and then cleared", async () => {
  const user = userEvent.setup();
  render(<Harness />);
  for (const name of ["5", "Decimal point", "2", "5", "9"]) await user.click(key(name));
  expect(amount()).toBe("$5.25");
  expect(screen.getByText("Two decimal places at most.")).toBeTruthy();
  await user.click(key("Delete last digit"));
  expect(screen.queryByText("Two decimal places at most.")).toBeNull();
});

test("a keyboard types too, except into a text field", async () => {
  const user = userEvent.setup();
  render(<Harness />);
  await user.keyboard("42.5");
  expect(amount()).toBe("$42.5");
  await user.keyboard("{Backspace}");
  expect(amount()).toBe("$42.");

  await user.click(screen.getByLabelText("Note"));
  await user.keyboard("7");
  expect(amount()).toBe("$42.");
  expect((screen.getByLabelText("Note") as HTMLInputElement).value).toBe("7");
});

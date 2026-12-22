// The router's pending rules. The shell is drawn with the pending component
// in the page's place (src/server/shellMode.ts), so its minimum display time
// is a floor on every cold open: the review measured ~540 ms to the first
// card row with the default 500 ms minimum.
import { expect, test } from "vitest";
import { getRouter } from "../../src/router";

test("the pending component never outstays a ready page", () => {
  expect(getRouter().options.defaultPendingMinMs).toBe(0);
});

import { expect, test } from "vitest";
import { handleHealth } from "../../src/routes/api/health";

test("health answers ok", async () => {
  const response = handleHealth(new Request("http://localhost/api/health"));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ ok: true });
});

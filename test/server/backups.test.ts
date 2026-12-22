// Who may ask when the last backup was, and what a record that can't be read
// says (docs/spec.md §7.6, §8). test/cli/backup.test.ts makes real ones.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { getLastBackup } from "../../src/server/fns/backups";
import { listPeople } from "../../src/server/fns/invites";
import { person } from "../helpers/people";
import { refusalOf } from "../helpers/refusal";
import { asUser, callServerFn, useTempDataDir } from "../helpers/server";

const data = useTempDataDir();
const record = (text: string) => writeFileSync(join(data.dir, "last-backup.json"), text);

test("only the admin is told: a member gets listPeople's 404, and nobody signed in a 401, record or none", async () => {
  const ann = await person("Ann", { isAdmin: true });
  const bob = await person("Bob");
  const refusals = async () => [await refusalOf(() => asUser(bob.cookie)(getLastBackup)), await refusalOf(() => callServerFn(getLastBackup))];
  const people = [await refusalOf(() => asUser(bob.cookie)(listPeople)), await refusalOf(() => callServerFn(listPeople))];
  expect(people.map(({ status }) => status)).toEqual([404, 401]);

  expect(await asUser(ann.cookie)(getLastBackup)).toBeNull();
  expect(await refusals()).toEqual(people);
  record(JSON.stringify({ finishedAt: "2027-03-12T09:15:00.000Z", missingPhotos: 2 }));
  expect(await asUser(ann.cookie)(getLastBackup)).toEqual({ finishedAt: "2027-03-12T09:15:00.000Z", missingPhotos: 2 });
  expect(await refusals()).toEqual(people);
  record("{");
  expect(await refusals()).toEqual(people);
});

test.each(["", "{", "null", "{}", '{"finishedAt":"yesterday","missingPhotos":0}', '{"finishedAt":"2027-03-12T09:15:00.000Z","missingPhotos":-1}'])(
  "a record that can't be read (%s) is an error, never 'none'",
  async (text) => {
    const ann = await person("Ann", { isAdmin: true });
    record(text);
    await expect(asUser(ann.cookie)(getLastBackup)).rejects.toThrow();
  }
);

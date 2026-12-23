import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { bumpFor, noteFor, releaseNotes, releaseVersion, withVersion } from "../../scripts/version";

test.each([
  ["feat: show the version", "minor"],
  ["feat(ui): show the version", "minor"],
  ["fix: the sheet slides", "patch"],
  ["chore(deps): bun", "patch"],
  ["Add the server", "patch"],
  ["feat!: drop the old backup", "major"],
  ["refactor(db)!: move the data", "major"],
  ["fix: paths\n\nBREAKING CHANGE: DATA_DIR moved", "major"],
  ["fix: avoid a BREAKING CHANGE in the schema", "patch"],
])("%j is a %s", (message, bump) => expect(bumpFor(message)).toBe(bump));

describe("the version to release", () => {
  test("moves by the largest change, and zeroes what is below it", () => {
    expect(releaseVersion("1.2.3", ["fix: a", "chore: b"], false)).toBe("1.2.4");
    expect(releaseVersion("1.2.3", ["fix: a", "feat: b", "chore: c"], false)).toBe("1.3.0");
    expect(releaseVersion("1.2.3", ["feat: a", "fix!: b"], false)).toBe("2.0.0");
    expect(releaseVersion("1.2.3", [], false)).toBe("1.2.4");
  });

  test("is package.json's own for the first release", () => {
    expect(releaseVersion("0.1.0", ["feat!: a"], true)).toBe("0.1.0");
  });

  test("is refused when the current one can't be read", () => {
    expect(() => releaseVersion("1.2.3-rc.1", ["fix: a"], false)).toThrow("not a version");
  });
});

test("only the version line of package.json changes", () => {
  const source = readFileSync(new URL("../../package.json", import.meta.url), "utf8");
  const { version } = JSON.parse(source) as { version: string };
  expect(withVersion(source, "9.8.7")).toBe(source.replace(`"version": "${version}"`, '"version": "9.8.7"'));
  expect(() => withVersion("{}", "1.0.0")).toThrow("no version field");
  // The next release has to be able to read the one that is there.
  expect(() => releaseVersion(version, [], false)).not.toThrow();
});

test("notes say what someone using Tally would notice, oldest first", () => {
  const newestFirst = ["chore(release): v1.0.0 [skip ci]", "refactor(auth): track sign-outs", "fix: b", "feat(ui): a", "docs: x", "feat!: gone"];
  expect(releaseNotes(newestFirst)).toBe(
    "## Breaking changes\n\n- gone\n\n## New\n\n- **ui:** a\n\n## Fixed\n\n- b\n\n## Other changes\n\n- **auth:** track sign-outs\n"
  );
  expect(releaseNotes(["chore: tidy"])).toBe("");
  expect(noteFor("Add the server\n\nBecause.")).toEqual({ section: "Other changes", line: "- Add the server" });
});

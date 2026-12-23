// What a release is called and what it says. .github/workflows/docker.yml runs
// this on every push to main: the commits since the last v* tag decide how far
// package.json's version moves (Conventional Commits), and are its notes.
import { appendFile } from "node:fs/promises";
import { $ } from "bun";

export type Bump = "major" | "minor" | "patch";

const RANK: Record<Bump, number> = { patch: 0, minor: 1, major: 2 };
const HEADER = /^([a-zA-Z]+)(\([^)]*\))?(!)?:\s/;
const BREAKING = /^BREAKING[ -]CHANGE\s*:/m;

/** The bump one commit message asks for. Anything unconventional is a patch. Pure. */
export function bumpFor(message: string): Bump {
  const [header = "", ...body] = message.split("\n");
  const match = HEADER.exec(header.trim());
  if (match?.[3] || BREAKING.test(body.join("\n"))) return "major";
  return match?.[1]?.toLowerCase() === "feat" ? "minor" : "patch";
}

/**
 * The version to release: `current` moved on by the largest bump `messages` ask
 * for. The first release (no tag yet) is `current` itself, so Tally starts at
 * the version package.json was given. Pure.
 */
export function releaseVersion(current: string, messages: readonly string[], first: boolean): string {
  const parts = /^(\d+)\.(\d+)\.(\d+)$/.exec(current.trim());
  if (!parts) throw new Error(`not a version: ${current}`);
  if (first) return current.trim();
  const [major, minor, patch] = parts.slice(1).map(Number) as [number, number, number];
  const bump = messages.map(bumpFor).reduce<Bump>((largest, next) => (RANK[next] > RANK[largest] ? next : largest), "patch");
  if (bump === "major") return `${major + 1}.0.0`;
  return bump === "minor" ? `${major}.${minor + 1}.0` : `${major}.${minor}.${patch + 1}`;
}

/** package.json with its version line rewritten, everything else byte for byte. Pure. */
export function withVersion(packageJson: string, version: string): string {
  const field = /^(\s*"version":\s*")[^"]*(")/m;
  if (!field.test(packageJson)) throw new Error("package.json has no version field");
  return packageJson.replace(field, `$1${version}$2`);
}

/** The release notes' sections, in the order they print. */
const SECTIONS = ["Breaking changes", "New", "Fixed", "Other changes"] as const;
type Section = (typeof SECTIONS)[number];

/** Commit types that change nothing anyone using Tally sees. The notes leave them out. */
const HOUSEKEEPING = new Set(["chore", "test", "ci", "docs", "build"]);

/** Where one commit goes in the notes, and its line there; null to leave it out. Pure. */
export function noteFor(message: string): { section: Section; line: string } | null {
  const header = (message.split("\n")[0] ?? "").trim();
  if (header === "") return null;
  const match = HEADER.exec(header);
  if (!match) return { section: "Other changes", line: `- ${header}` };
  const type = match[1]?.toLowerCase() ?? "";
  const scope = match[2]?.slice(1, -1).trim();
  const subject = header.slice(match[0].length).trim();
  const line = scope ? `- **${scope}:** ${subject}` : `- ${subject}`;
  if (bumpFor(message) === "major") return { section: "Breaking changes", line };
  if (type === "feat") return { section: "New", line };
  if (type === "fix" || type === "perf") return { section: "Fixed", line };
  return HOUSEKEEPING.has(type) ? null : { section: "Other changes", line };
}

/** Markdown notes for `messages`, given newest first as git log gives them; "" when nothing is worth saying. Pure. */
export function releaseNotes(messages: readonly string[]): string {
  const notes = [...messages].reverse().flatMap((message) => noteFor(message) ?? []);
  return SECTIONS.map((section) => ({ section, lines: notes.filter((note) => note.section === section).map(({ line }) => line) }))
    .filter(({ lines }) => lines.length > 0)
    .map(({ section, lines }) => `## ${section}\n\n${lines.join("\n")}\n`)
    .join("\n");
}

if (import.meta.main) {
  const tag = (await $`git describe --tags --match "v*" --abbrev=0`.nothrow().quiet()).stdout.toString().trim();
  // With no tag, every commit: the first release ships them all.
  const log = await $`git log ${tag ? `${tag}..HEAD` : "HEAD"} --format=%B%x00`.quiet();
  const messages = log.stdout
    .toString()
    .split("\0")
    .map((message) => message.trim())
    .filter(Boolean);

  const path = new URL("../package.json", import.meta.url).pathname;
  const source = await Bun.file(path).text();
  const version = releaseVersion((JSON.parse(source) as { version: string }).version, messages, tag === "");
  await Bun.write(path, withVersion(source, version));
  console.log(version);

  // Outside the repo, so the release commit can't pick them up.
  const notes = `${process.env.RUNNER_TEMP ?? "/tmp"}/release-notes.md`;
  await Bun.write(notes, releaseNotes(messages));
  if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `version=${version}\nnotes=${notes}\n`);
}

// What must not drift in the release workflow. Actions itself isn't run here.
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

type Step = { uses?: string; run?: string; name?: string; id?: string; if?: string; with?: Record<string, unknown> };
type Job = { needs?: string[]; if?: string; "timeout-minutes"?: number; permissions?: Record<string, string>; steps: Step[] };
const { jobs } = Bun.YAML.parse(read(".github/workflows/docker.yml")) as { jobs: Record<string, Job> };
const steps = (job: string) => jobs[job]?.steps ?? [];
const position = (job: string, name: string) => steps(job).findIndex((step) => step.name === name || step.id === name);

test("one Bun everywhere: the workflow, the image and the devcontainer", () => {
  const found = [
    ...Object.values(jobs).flatMap((job) => job.steps.flatMap((step) => (step.with?.["bun-version"] as string | undefined) ?? [])),
    ...[...read("docker/Dockerfile").matchAll(/^FROM oven\/bun:([\d.]+)/gm)].map((match) => match[1]),
    /bun-v([\d.]+)/.exec(read(".devcontainer/Dockerfile"))?.[1],
  ];
  expect(found.length).toBeGreaterThan(6);
  expect(new Set(found).size).toBe(1);
});

test("the devcontainer's browser is the one the tests want", () => {
  const { devDependencies } = JSON.parse(read("package.json")) as { devDependencies: Record<string, string> };
  expect(read(".devcontainer/Dockerfile")).toContain(`playwright@${devDependencies["@playwright/test"]} install`);
});

test("nothing is built until every gate passes, or released until it is built", () => {
  expect(jobs.build?.needs).toEqual(["check", "test", "lint", "e2e"]);
  expect(jobs.release?.needs).toEqual(["build"]);
  expect(jobs.release?.if).toBe("github.event_name == 'push'");
  for (const [name, job] of Object.entries(jobs)) expect(job["timeout-minutes"], name).toBeGreaterThan(0);
});

test("the version is in package.json before the build, from the whole history", () => {
  expect(position("build", "bump")).toBeGreaterThan(-1);
  expect(position("build", "bump")).toBeLessThan(position("build", "build"));
  for (const job of ["build", "release"]) expect(steps(job)[0]?.with?.["fetch-depth"], job).toBe(0);
});

test("the image is published, then its version recorded without starting another run, then the release", () => {
  const order = ["bump", "publish the image", "record the version", "publish the release"].map((name) => position("release", name));
  expect(order).not.toContain(-1);
  expect(order).toEqual([...order].sort((a, b) => a - b));
  const record = steps("release")[order[2] as number]?.run;
  expect(record).toContain("[skip ci]");
  expect(record).toContain("git push --atomic");
});

test("only the release may write to the repository", () => {
  expect(Object.entries(jobs).flatMap(([name, job]) => (job.permissions?.contents === "write" ? [name] : []))).toEqual(["release"]);
});

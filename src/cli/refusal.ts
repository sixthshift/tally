import { KeyConfigError } from "../server/crypto";

/** A command stopped for a reason worth telling. Its message is printed as it is, so it never holds a secret. */
export class Refusal extends Error {
  override readonly name = "Refusal";
}

const NO_ROOM = new Set(["ENOSPC", "SQLITE_FULL"]);

/** What to print for a failure. Anything unexpected is named only by its code: its message could carry a stored value. */
export function explain(error: unknown): string {
  if (error instanceof Refusal || error instanceof KeyConfigError) return error.message;
  const { code, name } = error as { code?: unknown; name?: unknown };
  if (NO_ROOM.has(String(code))) return "The disk is full.";
  return `Something went wrong (${String(code ?? name ?? "unknown error")}).`;
}

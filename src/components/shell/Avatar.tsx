import { cardTone } from "../card/tone";

/** A person's initial on a disc, in a tone of their own. Decorative: their name is always beside it. */
export function Avatar({ name, large = false }: { name: string; large?: boolean }) {
  return (
    <span
      aria-hidden="true"
      {...cardTone(name, "active", `flex shrink-0 items-center justify-center rounded-full font-semibold ${large ? "size-14 text-2xl" : "size-9 text-sm"}`)}
    >
      {[...name.trim()][0]?.toUpperCase()}
    </span>
  );
}

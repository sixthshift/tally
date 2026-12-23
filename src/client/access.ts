// What this phone may do right now (docs/spec.md §6, §10), in one place, so
// every page disables the same buttons for the same reasons and says why.
//
//   const access = useWriteAccess();
//   <Button disabled={!access.canChange}>Edit</Button>
//   {access.changeReason && <p>{access.changeReason}</p>}
import { useLocalState } from "./data";

export type WriteAccess = {
  /** Spends, top-ups, checks and undo: offline-capable, but not signed out (read-only) and not before the first sync. */
  canLog: boolean;
  logReason?: string;
  /** Everything online-only: cards, photos, wallets, invites, PIN reveal. */
  canChange: boolean;
  /** The short reason the online-only buttons are off. */
  changeReason?: string;
  signedOut: boolean;
  online: boolean;
};

export const SIGNED_OUT_REASON = "Sign in to make changes.";
export const OFFLINE_REASON = "Needs a connection.";

/** The pure rule behind `useWriteAccess`. */
export function writeAccess(state: { online: boolean; hasCopy: boolean; error?: string }): WriteAccess {
  const signedOut = state.error === "signed-out";
  const logReason = signedOut ? SIGNED_OUT_REASON : !state.hasCopy ? "Tally hasn't synced on this device yet." : undefined;
  const changeReason = signedOut ? SIGNED_OUT_REASON : !state.online ? OFFLINE_REASON : undefined;
  return {
    canLog: logReason === undefined,
    ...(logReason === undefined ? {} : { logReason }),
    canChange: changeReason === undefined,
    ...(changeReason === undefined ? {} : { changeReason }),
    signedOut,
    online: state.online,
  };
}

export function useWriteAccess(): WriteAccess {
  const { online, snapshot, error } = useLocalState();
  return writeAccess({ online, hasCopy: snapshot !== undefined, error });
}

// The state behind the sign-in and link pages, kept apart from their markup
// so the pages can be restyled without touching it.
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { DEAD_LINK, type InviteNames, REDEEM_HEADER } from "../domain/auth";
import { acceptInvite } from "../server/fns/invites";
import { type AuthResult, registerWithLink, signInAndStay, signInWithPasskey, signOut } from "./auth";
import { syncNow, unsentCount } from "./data";
import { isNotFound } from "./online";
import { problemText } from "./problem";
import { timed } from "./sync/engine";

export type FlowState = { busy: boolean; error?: string };

/** Run one auth step at a time, keep its error, and go home when it works, unless it says to stay. */
function useStep(): [FlowState, (step: () => Promise<AuthResult>) => Promise<void>] {
  const navigate = useNavigate();
  const [state, setState] = useState<FlowState>({ busy: false });
  async function run(step: () => Promise<AuthResult>) {
    setState({ busy: true });
    let result: AuthResult;
    try {
      result = await step();
    } catch (error) {
      result = { ok: false, message: problemText(error) };
    }
    if (result.ok) {
      setState({ busy: false });
      if (!result.stay) await navigate({ to: "/" });
    } else setState({ busy: false, error: result.message });
  }
  return [state, run];
}

export function useSignIn() {
  const [state, run] = useStep();
  return { ...state, signIn: () => run(signInWithPasskey) };
}

/** Invite page: sign in and go on with the invite. The token never leaves the page. */
export function useSignInHere() {
  const [state, run] = useStep();
  return { ...state, signIn: () => run(signInAndStay) };
}

/** Setup and invite pages: a name, then a passkey on this device. */
export function useRegister(token: string) {
  const [name, setName] = useState("");
  const [state, run] = useStep();
  return {
    ...state,
    name,
    setName,
    register: () => {
      if (!name.trim()) return run(async () => ({ ok: false, message: "Enter your name" }));
      return run(() => registerWithLink(token, name.trim()));
    },
  };
}

/** Device link page: a passkey for the link's owner, no name asked. */
export function useAddDevice(token: string) {
  const [state, run] = useStep();
  return { ...state, addDevice: () => run(() => registerWithLink(token)) };
}

/** How long the invite page waits to hear whose invite it is before going on without. */
export const INVITE_WAIT_MS = 5_000;

/** What a link leads to. "unknown" when nobody could say: joining will find out. */
export type InviteLook = "checking" | "dead" | "unknown" | InviteNames;

async function lookAtInvite(token: string, signal: AbortSignal): Promise<InviteLook> {
  // Encoded, because a header can't hold every character a mangled link can. It changes nothing in a real token.
  const response = await fetch("/api/invite", { method: "POST", headers: { [REDEEM_HEADER]: encodeURIComponent(token) }, signal });
  const body = (await response.json()) as Partial<InviteNames> & { message?: unknown };
  if (response.status === 404 && body.message === DEAD_LINK) return "dead";
  const { inviterName, walletName } = body;
  return response.ok && typeof inviterName === "string" && typeof walletName === "string" ? { inviterName, walletName } : "unknown";
}

/** Invite page: whose invite this is. Looking doesn't use it up. The first answer stands, so the page never changes under someone typing. */
export function useInviteLook(token: string): InviteLook {
  const [look, setLook] = useState<InviteLook>("checking");
  useEffect(() => {
    const controller = new AbortController();
    const settle = (answer: InviteLook) => {
      if (controller.signal.aborted) return;
      setLook(answer);
      controller.abort();
    };
    const timer = setTimeout(() => settle("unknown"), INVITE_WAIT_MS);
    void lookAtInvite(token, controller.signal)
      .then(settle, () => settle("unknown"))
      .finally(() => clearTimeout(timer));
    return () => controller.abort();
  }, [token]);
  return look;
}

/** Invite page while signed in: join the wallet. */
export function useJoin(token: string) {
  const [state, run] = useStep();
  return {
    ...state,
    join: () =>
      run(async () => {
        try {
          await timed((signal) => acceptInvite({ data: { token }, signal }));
          // Home reads the phone's copy, which doesn't have this wallet yet.
          await syncNow();
          return { ok: true };
        } catch (error) {
          // The server refuses a dead link as not found; say what that means here.
          if (isNotFound(error)) return { ok: false, message: DEAD_LINK };
          throw error;
        }
      }),
  };
}

/** Sign out, asking first when that would delete something unsent. `onProblem` hears why it didn't fully work. */
export function useSignOut(onProblem: (message: string) => void) {
  const [busy, setBusy] = useState(false);
  /** How many unsent changes the person has been told about and not yet answered for. */
  const [unsent, setUnsent] = useState(0);
  const confirm = async () => {
    setBusy(true);
    try {
      await signOut();
    } catch (error) {
      onProblem(error instanceof Error ? error.message : "That didn't work. Try again.");
    } finally {
      setBusy(false);
    }
  };
  return {
    busy,
    unsent,
    ask: async () => {
      // Counted now, from storage: another tab may have queued some.
      const count = await unsentCount();
      if (count > 0) setUnsent(count);
      else await confirm();
    },
    cancel: () => setUnsent(0),
    confirm,
  };
}

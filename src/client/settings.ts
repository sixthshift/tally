// Settings in the browser (docs/spec.md §3.7, §3.8): wallets and members,
// invites, device links, passkeys, your name, and the admin's People list
// and last backup.
// All online-only (§6): they go straight to the server, through `online()`
// so offline they fail at once, and each change is followed by a sync. The
// wallets themselves are read from the local copy (`useSnapshot().wallets`).
import { useCallback, useEffect, useRef, useState } from "react";
import { type DeletedWalletView, Name } from "../domain/wallet";
import {
  beginPasskeyCheck,
  deletePasskey,
  endOtherSessions,
  listPasskeys,
  type PasskeyView,
  renameMe as renameMeOnServer,
  renamePasskey,
} from "../server/fns/account";
import { getLastBackup, type LastBackup } from "../server/fns/backups";
import { createDeviceLink, createInvite, listInvites, listPeople, type OutstandingInvite, type PersonView, revokeInvite } from "../server/fns/invites";
import { createWallet, deleteWallet, leaveWallet, listDeletedWallets, removeMember, renameWallet, restoreWallet, setRole } from "../server/fns/wallets";
import { authClient } from "./auth";
import { useSyncState } from "./data";
import { isNotFound, online } from "./online";
import { confirmWithPasskey } from "./passkeyCheck";
import { problemText } from "./problem";

export type { LastBackup, OutstandingInvite, PasskeyView, PersonView };
export type LinkResult = { url: string; expiresAt: string };

/** Run one change at a time, holding its error. `run` resolves to whether it worked. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const run = useCallback(async (step: () => Promise<unknown>): Promise<boolean> => {
    setBusy(true);
    setError(undefined);
    try {
      await step();
      return true;
    } catch (e) {
      setError(problemText(e));
      return false;
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, error, run, clearError: () => setError(undefined) };
}

/** Make a link on demand and hold the latest one, or the reason it failed. */
function useLinkMaker(make: () => Promise<LinkResult>) {
  const [link, setLink] = useState<LinkResult | undefined>();
  const action = useAction();
  return {
    link,
    error: action.error,
    busy: action.busy,
    make: () => action.run(async () => setLink(await make())),
  };
}

/**
 * A fresh passkey check for a guarded action (§7.1), then the action with
 * its assertion. The server says there's nothing to check with by issuing no
 * challenge, and the action then goes without one.
 */
async function withPasskeyCheck<T>(
  begin: () => Promise<Parameters<typeof confirmWithPasskey>[0] | null>,
  act: (assertion: Awaited<ReturnType<typeof confirmWithPasskey>> | undefined) => Promise<T>
): Promise<T> {
  const options = await begin();
  return act(options === null ? undefined : await confirmWithPasskey(options));
}

/**
 * A single-use link adding a passkey on another device, valid 15 minutes
 * (§3.7). Another person's id: admin only. Either way it asks for a passkey
 * check first, since the link is a new way into an account.
 */
export function useDeviceLink(userId?: string) {
  return useLinkMaker(
    online(() =>
      withPasskeyCheck(
        () => beginPasskeyCheck({ data: { action: "device-link", ...(userId === undefined ? {} : { userId }) } }),
        (assertion) =>
          createDeviceLink({ data: { ...(userId === undefined ? {} : { userId }), ...(assertion === undefined ? {} : { assertion: assertion as never }) } })
      )
    )
  );
}

/** Something fetched from the server on mount and on `reload`, for the parts of Settings the local copy doesn't hold. */
function useFetched<T>(fetcher: () => Promise<T>, enabled: boolean) {
  const [data, setData] = useState<T | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [loading, setLoading] = useState(enabled);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the fetcher is rebuilt each render; its identity is the key below.
  const reload = useCallback(async () => {
    if (!enabled) return;
    setLoading(true);
    try {
      setData(await online(fetcher)());
      setError(undefined);
    } catch (e) {
      setError(problemText(e));
    } finally {
      setLoading(false);
    }
  }, [enabled]);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { data, error, loading, reload };
}

/** A wallet's invites still waiting to be used. Owners only; pass `enabled: false` otherwise. */
export function useOutstandingInvites(walletId: string, enabled: boolean) {
  const fetched = useFetched(() => listInvites({ data: { walletId } }), enabled);
  return { ...fetched, revoke: (inviteId: string) => online(() => revokeInvite({ data: { inviteId } }))() };
}

/**
 * The deleted wallets you can restore, asked for again after each sync, in case
 * another owner has deleted or restored one. Not through `online()`, which
 * would start the sync that asks again. Never kept on the phone.
 */
export function useDeletedWallets(enabled: boolean) {
  const { lastSyncedAt } = useSyncState();
  const [wallets, setWallets] = useState<DeletedWalletView[]>([]);
  const [error, setError] = useState<string | undefined>();
  const run = useRef(0);
  const reload = useCallback(async () => {
    const mine = ++run.current;
    try {
      const found = await listDeletedWallets();
      if (run.current !== mine) return;
      setWallets(found);
      setError(undefined);
    } catch (e) {
      if (run.current === mine) setError(problemText(e));
    }
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: each sync is a reason to ask again.
  useEffect(() => {
    if (enabled) void reload();
    return () => void run.current++;
  }, [enabled, lastSyncedAt, reload]);
  return { wallets, error, reload };
}

/** Everyone on the instance. Admin only. */
export function usePeople(enabled: boolean) {
  return useFetched(() => listPeople(), enabled);
}

/** When the backup command last finished; null when none is recorded. Admin only, and never kept on the phone. */
export function useLastBackup(enabled: boolean) {
  return useFetched(() => getLastBackup(), enabled);
}

/** Validate a name as the server does, or throw the reason. */
function validName(name: string): string {
  const parsed = Name.safeParse(name);
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "Enter a name");
  return parsed.data;
}

/** For a passkey that isn't there: gone from another device, or by a removal whose reply was lost. */
export const PASSKEY_GONE = "That passkey has already been removed.";

/** Your passkeys, with rename, and remove after a passkey check (§7.1). One that turns out to have gone leaves the list too. */
export function usePasskeys(enabled: boolean) {
  const fetched = useFetched(() => listPasskeys(), enabled);
  const change = async (step: () => Promise<unknown>) => {
    try {
      await step();
    } catch (error) {
      if (isNotFound(error)) void fetched.reload();
      throw error;
    }
    await fetched.reload();
  };
  return {
    ...fetched,
    rename: online((passkeyId: string, name: string) => change(async () => renamePasskey({ data: { passkeyId, name: validName(name) } }))),
    remove: online((passkeyId: string) =>
      change(() =>
        withPasskeyCheck(
          () => beginPasskeyCheck({ data: { action: "delete-passkey", passkeyId } }),
          (assertion) => deletePasskey({ data: { passkeyId, ...(assertion === undefined ? {} : { assertion: assertion as never }) } })
        )
      )
    ),
  };
}

/** End your sessions on every other device, after a passkey check (§7.1). */
export const signOutOtherDevices = online(async () => {
  await withPasskeyCheck(
    () => beginPasskeyCheck({ data: { action: "end-sessions" } }),
    (assertion) => endOtherSessions({ data: assertion === undefined ? {} : { assertion: assertion as never } })
  );
});

/** Change your own name. Validated here and again on the server. */
export const renameMe = online(async (name: string) => {
  await renameMeOnServer({ data: { name: validName(name) } });
  // The session's copy of the name, for anything that reads it.
  await authClient.getSession({ query: { disableCookieCache: true } });
});

export const walletActions = {
  /** A single-use invite link, valid 48 hours (§3.7). */
  invite: online((walletId: string): Promise<LinkResult> => createInvite({ data: { walletId } })),
  create: online((name: string) => createWallet({ data: { name: validName(name) } })),
  rename: online((walletId: string, name: string) => renameWallet({ data: { walletId, name: validName(name) } })),
  remove: online((walletId: string) => deleteWallet({ data: { walletId } })),
  restore: online((walletId: string) => restoreWallet({ data: { walletId } })),
  leave: online((walletId: string) => leaveWallet({ data: { walletId } })),
  removeMember: online((walletId: string, userId: string) => removeMember({ data: { walletId, userId } })),
  setRole: online((walletId: string, userId: string, role: "owner" | "member") => setRole({ data: { walletId, userId, role } })),
};

/** Share a link with the phone's share sheet, where there is one. Resolves to whether it was shared. */
export async function shareLink(url: string, title: string): Promise<boolean> {
  if (typeof navigator === "undefined" || typeof navigator.share !== "function") return false;
  try {
    await navigator.share({ title, url });
    return true;
  } catch {
    return false;
  }
}

export function canShare(): boolean {
  return typeof navigator !== "undefined" && typeof navigator.share === "function";
}

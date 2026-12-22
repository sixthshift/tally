import { Button } from "@sixthshift/design-system/button";
import { useState } from "react";
import { useSyncState } from "../../client/data";
import { AppLink } from "../ui/AppLink";
import { EmptyState } from "./EmptyState";

/** Whether this phone's copy may be behind: from a sync failing until one works, so not only while the sync line says so. */
function useMayBeBehind(): boolean {
  const { online, error, lastSyncedAt } = useSyncState();
  const failing = !online || error !== undefined;
  /** The last sync that had worked when they began to fail. */
  const [behind, setBehind] = useState(failing ? { lastSyncedAt } : undefined);
  if (failing && behind === undefined) setBehind({ lastSyncedAt });
  // The signal coming back clears the error before the sync it starts has an answer.
  if (!failing && behind !== undefined && behind.lastSyncedAt !== lastSyncedAt) setBehind(undefined);
  return failing || behind !== undefined;
}

/**
 * Home and Add card for someone in no wallet (spec §3.5): theirs was deleted,
 * or they left or were removed. Or they have just joined one, and the phone
 * hasn't heard. Show it only once the phone has a copy.
 */
export function NoWallet() {
  if (useMayBeBehind()) {
    return (
      <EmptyState
        title="No wallet on this phone yet"
        body="You weren't in one when this phone last synced. If you've joined one since, its cards will show after the next sync."
      />
    );
  }
  return (
    <EmptyState
      title="You're not in a wallet"
      body="Every card lives in a wallet. Make one, or ask for an invite to someone else's. If yours was deleted, anyone who owned it can restore it in Settings."
      action={
        <Button asChild variant="solid" intent="brand" size="xl">
          <AppLink href="/settings#wallets">Go to wallets</AppLink>
        </Button>
      }
    />
  );
}

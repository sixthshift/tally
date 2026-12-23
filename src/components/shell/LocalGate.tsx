import { Button } from "@sixthshift/design-system/button";
import type { ReactNode } from "react";
import { useLocalCopy, useSyncState } from "../../client/data";
import { AppLink } from "../ui/AppLink";
import { OfflineIcon } from "../ui/icons";
import { EmptyState } from "./EmptyState";
import { RoutePending } from "./RouteStates";

/**
 * What a signed-in page shows before it has anything to show (docs/spec.md
 * §6, §10): a beat of nothing while IndexedDB is read, then, on a phone that
 * has never synced, either "getting your cards" or why it can't yet.
 * Once the phone holds a copy, the page itself.
 */
export function LocalGate({ children }: { children: ReactNode }) {
  const copy = useLocalCopy();
  const sync = useSyncState();
  if (!copy.loaded) return <RoutePending label="Opening your cards" />;
  if (copy.present) return <>{children}</>;
  if (sync.error === "signed-out") {
    return (
      <EmptyState
        title="Sign in to see your cards"
        body="This device doesn't have a copy of your cards yet."
        action={
          <Button asChild variant="solid" intent="brand" size="xl">
            <AppLink href="/signin">Sign in</AppLink>
          </Button>
        }
      />
    );
  }
  if (!sync.online || sync.error === "offline" || sync.error === "unreachable") {
    return (
      <EmptyState
        icon={<OfflineIcon size={24} />}
        title={sync.online ? "Can't reach Tally" : "You're offline"}
        body="The first time on this device, Tally needs a connection to fetch your cards. After that they work offline."
      />
    );
  }
  return <RoutePending label="Getting your cards" />;
}

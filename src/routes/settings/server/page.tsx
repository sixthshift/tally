import { useWriteAccess } from "../../../client/access";
import { useSnapshot } from "../../../client/data";
import { AppShell } from "../../../components/shell/AppShell";
import { EmptyState } from "../../../components/shell/EmptyState";
import { LocalGate } from "../../../components/shell/LocalGate";
import { Backups } from "../components/Backups";
import { People } from "../components/People";

/** What the person who runs Tally looks after (spec §3.8). The server checks for itself that it's them. */
export function ServerPage() {
  const { me } = useSnapshot();
  const access = useWriteAccess();
  return (
    <AppShell title="People and backups" back={{ href: "/settings" }} current="settings">
      <LocalGate>
        {me?.isAdmin ? (
          <div className="flex flex-col gap-7">
            <People meId={me.id} access={access} />
            <Backups access={access} />
          </div>
        ) : (
          <EmptyState title="Only the admin sees this" body="That's whoever set this Tally up." />
        )}
      </LocalGate>
    </AppShell>
  );
}

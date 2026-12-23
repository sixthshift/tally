import { useWriteAccess } from "../../../client/access";
import { AppShell } from "../../../components/shell/AppShell";
import { LocalGate } from "../../../components/shell/LocalGate";
import { Devices } from "../components/Devices";

export function DevicesPage() {
  const access = useWriteAccess();
  return (
    <AppShell title="Devices" back={{ href: "/settings" }} current="settings">
      <LocalGate>
        <Devices access={access} />
      </LocalGate>
    </AppShell>
  );
}

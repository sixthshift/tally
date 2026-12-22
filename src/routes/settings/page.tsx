import { Button } from "@sixthshift/design-system/button";
import { useWriteAccess } from "../../client/access";
import { useSnapshot } from "../../client/data";
import { renameMe } from "../../client/settings";
import { SignOutButton } from "../../components/auth/SignOutButton";
import { AppShell } from "../../components/shell/AppShell";
import { LocalGate } from "../../components/shell/LocalGate";
import { DataCard, Section } from "../../components/shell/Section";
import { AppLink } from "../../components/ui/AppLink";
import { Appearance } from "./components/Appearance";
import { Backups } from "./components/Backups";
import { Devices } from "./components/Devices";
import { InlineName } from "./components/InlineName";
import { People } from "./components/People";
import { Wallets } from "./components/Wallets";

export function SettingsPage() {
  return (
    <AppShell title="Settings" current="settings">
      <LocalGate>
        <Settings />
      </LocalGate>
    </AppShell>
  );
}

function Settings() {
  const { me, wallets } = useSnapshot();
  const access = useWriteAccess();
  if (me === undefined) return null;
  return (
    <div className="flex flex-col gap-7">
      {access.signedOut && (
        <div className="flex flex-col gap-3 rounded-lg border border-border-normal bg-bg-normal p-4">
          <p>You're signed out. This phone still shows its copy of your cards, read-only. Sign in to change anything here.</p>
          <Button asChild variant="solid" intent="brand" size="xl">
            <AppLink href="/signin">Sign in</AppLink>
          </Button>
        </div>
      )}

      <Section title="Profile">
        <DataCard>
          <InlineName
            label="Your name"
            value={me.name}
            description="What the people you share wallets with see."
            disabled={!access.canChange}
            onSave={renameMe}
          />
        </DataCard>
      </Section>

      <Devices access={access} />
      <Wallets wallets={wallets} meId={me.id} access={access} />
      {me.isAdmin && <People meId={me.id} access={access} />}
      {me.isAdmin && <Backups access={access} />}
      <Appearance />
      <SignOut />
    </div>
  );
}

function SignOut() {
  return (
    <Section title="This phone">
      <DataCard className="gap-3 divide-y-0 p-4">
        <p className="text-fg-subtle text-sm">Signing out also removes Tally's copy of your cards from this phone, including anything not yet sent.</p>
        <SignOutButton />
      </DataCard>
    </Section>
  );
}

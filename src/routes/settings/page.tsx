import { Button } from "@sixthshift/design-system/button";
import { useRef } from "react";
import { useWriteAccess } from "../../client/access";
import { useSnapshot } from "../../client/data";
import { renameMe } from "../../client/settings";
import { SignOutButton } from "../../components/auth/SignOutButton";
import { AppShell } from "../../components/shell/AppShell";
import { Avatar } from "../../components/shell/Avatar";
import { LocalGate } from "../../components/shell/LocalGate";
import { DataCard, LinkRow, Section } from "../../components/shell/Section";
import { AppLink } from "../../components/ui/AppLink";
import { CardsIcon, DeviceIcon, ServerIcon } from "../../components/ui/icons";
import type { WalletView } from "../../domain/wallet";
import { BUILD } from "../../lib/version";
import { Appearance } from "./components/Appearance";
import { DeletedWallets } from "./components/DeletedWallets";
import { InlineName } from "./components/InlineName";
import { NewWallet } from "./components/NewWallet";

export function SettingsPage() {
  return (
    <AppShell title="Settings" current="settings" wide>
      <LocalGate>
        <Settings />
      </LocalGate>
    </AppShell>
  );
}

/** Who shares a wallet with `meId`: "Just you", "You and Ben", "You, Ben and Mum", "You and 4 others". Pure. */
export function sharedWith(wallet: Pick<WalletView, "members">, meId: string): string {
  const others = wallet.members.filter((member) => member.userId !== meId).map((member) => member.name);
  if (others.length === 0) return "Just you";
  if (others.length > 2) return `You and ${others.length} others`;
  return others.length === 1 ? `You and ${others[0]}` : `You, ${others[0]} and ${others[1]}`;
}

function Settings() {
  const { me, wallets } = useSnapshot();
  const access = useWriteAccess();
  const walletList = useRef<HTMLDivElement>(null);
  if (me === undefined) return null;
  return (
    // Two columns where there is room: who you share with, then you and this device.
    <div className="flex flex-col gap-7 lg:grid lg:grid-cols-2 lg:items-start lg:gap-10">
      {access.signedOut && (
        <div className="flex flex-col gap-3 rounded-xl border border-border-subtle bg-bg-normal p-4 lg:col-span-2">
          <p>You're signed out. This device still shows its copy of your cards, read-only. Sign in to change anything here.</p>
          <Button asChild variant="solid" intent="brand" size="xl">
            <AppLink href="/signin">Sign in</AppLink>
          </Button>
        </div>
      )}

      <div className="flex flex-col gap-7">
        <DataCard>
          <InlineName icon={<Avatar name={me.name} large />} heading label="Your name" value={me.name} disabled={!access.canChange} onSave={renameMe} />
        </DataCard>

        <Section title="Wallets">
          <div ref={walletList} tabIndex={-1} className="flex flex-col gap-4 outline-hidden">
            <DataCard>
              {wallets.map((wallet) => (
                <LinkRow
                  key={wallet.id}
                  href={`/settings/wallets/${wallet.id}`}
                  icon={<CardsIcon size={22} />}
                  label={wallet.name}
                  description={sharedWith(wallet, me.id)}
                />
              ))}
              <NewWallet access={access} />
            </DataCard>
            {/* Keyed, so a list fetched for one person is never shown to the next. */}
            <DeletedWallets key={me.id} canChange={access.canChange} onRestored={() => walletList.current?.focus()} />
          </div>
        </Section>
      </div>
      <div className="flex flex-col gap-7">
        <Section title="Your account">
          <DataCard>
            <LinkRow href="/settings/devices" icon={<DeviceIcon size={22} />} label="Devices" description="Add a device, or sign one out" />
            {me.isAdmin && (
              <LinkRow href="/settings/server" icon={<ServerIcon size={22} />} label="People and backups" description="Because you run this Tally" />
            )}
          </DataCard>
        </Section>

        <Appearance />

        <div className="flex flex-col gap-2">
          <SignOutButton />
          <p className="px-4 text-center text-fg-subtle text-sm">This also removes your cards from this device, with anything not yet sent.</p>
        </div>
      </div>
      {/* The version on this device, which can be behind the server's until it reloads. */}
      <p className="text-center text-fg-subtle text-sm lg:col-span-2">{BUILD}</p>
    </div>
  );
}

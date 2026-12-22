import { Button } from "@sixthshift/design-system/button";
import { Message } from "@sixthshift/design-system/message";
import { toast } from "@sixthshift/design-system/overlay";
import { useState } from "react";
import type { WriteAccess } from "../../../client/access";
import { isNotFound } from "../../../client/online";
import { PASSKEY_GONE, type PasskeyView, signOutOtherDevices, useDeviceLink, usePasskeys } from "../../../client/settings";
import { TOAST_FULL_WIDTH_CLASS } from "../../../components/shell/AppShell";
import { DataCard, Row, Section } from "../../../components/shell/Section";
import { ConfirmModal } from "../../../components/ui/ConfirmModal";
import { WRAP_LG, WRAP_XL } from "../../../components/ui/narrow";
import { formatDate } from "../../../lib/dates";
import { InlineName } from "./InlineName";
import { LinkBox } from "./LinkBox";

/** What ending another device's session can't do, said before both actions that do it. */
const OTHER_DEVICES_LIMITS =
  "Any device link not used yet stops working. A device keeps the copy of your cards it already has. If one is lost, also check your wallets for people and invites you don't recognise.";

/** Settings › Devices (spec §3.7, §3.8): your passkeys, a link to add another device, and signing the others out. */
export function Devices({ access }: { access: WriteAccess }) {
  const passkeys = usePasskeys(access.canChange);
  const device = useDeviceLink();
  const [removing, setRemoving] = useState<PasskeyView | undefined>();
  const [endingOthers, setEndingOthers] = useState(false);
  const list = passkeys.data ?? [];
  const rename = async (passkey: PasskeyView, name: string) => {
    try {
      await passkeys.rename(passkey.id, name);
    } catch (error) {
      if (!isNotFound(error)) throw error;
      // A toast, because its row, and any words in it, is about to go.
      toast({ intent: "danger", className: TOAST_FULL_WIDTH_CLASS, title: `Couldn't rename ${passkey.name}`, children: PASSKEY_GONE });
    }
  };

  return (
    <Section title="Devices">
      <p className="px-1 text-fg-subtle text-sm">
        Each passkey signs you in on one device. To use Tally on another phone, add a device from here. Adding a device, removing a passkey and signing out your
        other devices each ask for your passkey first.
      </p>
      <DataCard>
        {!access.canChange ? (
          <Row label="Passkeys" description={access.changeReason} />
        ) : passkeys.error !== undefined ? (
          <Row label="Passkeys" description={<span className="text-fg-danger">{passkeys.error}</span>}>
            <Button type="button" variant="outline" intent="neutral" size="lg" className={WRAP_LG} onClick={() => void passkeys.reload()}>
              Try again
            </Button>
          </Row>
        ) : passkeys.loading && list.length === 0 ? (
          <Row label="Passkeys" description="Loading…" />
        ) : (
          list.map((passkey) => (
            <InlineName
              key={passkey.id}
              label="Passkey name"
              value={passkey.name}
              description={
                list.length < 2
                  ? `Added ${formatDate(passkey.createdAt)}. Your only passkey, so it can't be removed.`
                  : `Added ${formatDate(passkey.createdAt)}`
              }
              onSave={(name) => rename(passkey, name)}
              actions={
                list.length < 2 ? undefined : (
                  <Button
                    type="button"
                    variant="ghost"
                    intent="neutral"
                    size="lg"
                    className={WRAP_LG}
                    aria-label={`Remove passkey ${passkey.name}`}
                    onClick={() => setRemoving(passkey)}
                  >
                    Remove
                  </Button>
                )
              }
            />
          ))
        )}
        <div className="flex flex-col gap-3 px-4 py-3">
          <Button
            type="button"
            variant="outline"
            intent="neutral"
            size="xl"
            className={`${WRAP_XL} px-3`}
            disabled={!access.canChange}
            loading={device.busy}
            onClick={() => void device.make()}
          >
            Add a device
          </Button>
          {device.error !== undefined && <Message intent="danger">{device.error}</Message>}
          {device.link !== undefined && (
            <LinkBox label="Device link" url={device.link.url} expiresAt={device.link.expiresAt} shareTitle="Add a device to Tally" />
          )}
          <Button
            type="button"
            variant="ghost"
            intent="neutral"
            size="xl"
            className={`${WRAP_XL} px-3`}
            disabled={!access.canChange}
            onClick={() => setEndingOthers(true)}
          >
            Sign out my other devices
          </Button>
        </div>
      </DataCard>
      {removing !== undefined && (
        <ConfirmModal
          title={`Remove ${removing.name}?`}
          confirm="Remove passkey"
          gone={PASSKEY_GONE}
          onClose={() => setRemoving(undefined)}
          onConfirm={() => passkeys.remove(removing.id)}
        >
          <p>The device it's on won't be able to sign in with it any more. This also signs out all your other devices, but not this one.</p>
          <p>{OTHER_DEVICES_LIMITS}</p>
          <p>You'll confirm with your passkey next.</p>
        </ConfirmModal>
      )}
      {endingOthers && (
        <ConfirmModal
          title="Sign out your other devices?"
          confirm="Sign out other devices"
          onClose={() => setEndingOthers(false)}
          onConfirm={async () => {
            await signOutOtherDevices();
            toast({ intent: "neutral", className: TOAST_FULL_WIDTH_CLASS, title: "Your other devices are signed out" });
          }}
        >
          <p>Every device signed in as you, except this one, stops syncing. A device that still has its passkey can sign in again.</p>
          <p>{OTHER_DEVICES_LIMITS}</p>
          <p>You'll confirm with your passkey next.</p>
        </ConfirmModal>
      )}
    </Section>
  );
}

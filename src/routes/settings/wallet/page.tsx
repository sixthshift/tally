// One wallet (spec §3.7, §3.8): who is in it, inviting someone, its name, and
// leaving or deleting it. Read from the local copy, changed online.
import { Button } from "@sixthshift/design-system/button";
import { Message } from "@sixthshift/design-system/message";
import { toast } from "@sixthshift/design-system/overlay";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useWriteAccess, type WriteAccess } from "../../../client/access";
import { useSnapshot } from "../../../client/data";
import { isNotFound } from "../../../client/online";
import { problemText } from "../../../client/problem";
import { type LinkResult, useAction, useOutstandingInvites, walletActions } from "../../../client/settings";
import { showUndoToast } from "../../../components/card/entryToast";
import { AppShell, TOAST_FULL_WIDTH_CLASS } from "../../../components/shell/AppShell";
import { Avatar } from "../../../components/shell/Avatar";
import { EmptyState } from "../../../components/shell/EmptyState";
import { LocalGate } from "../../../components/shell/LocalGate";
import { ActionRow, DataCard, Section } from "../../../components/shell/Section";
import { AppLink } from "../../../components/ui/AppLink";
import { ConfirmModal } from "../../../components/ui/ConfirmModal";
import { BinIcon, LeaveIcon } from "../../../components/ui/icons";
import { WRAP_LG, WRAP_XL } from "../../../components/ui/narrow";
import type { MemberView, WalletView } from "../../../domain/wallet";
import { restoreDeletedWallet } from "../components/DeletedWallets";
import { InlineName } from "../components/InlineName";
import { formatUntil, LinkBox } from "../components/LinkBox";
import { Route } from "./route";

export function WalletPage() {
  const { id } = Route.useParams();
  const { me, wallets } = useSnapshot();
  const access = useWriteAccess();
  const wallet = wallets.find((candidate) => candidate.id === id);
  return (
    <AppShell title={wallet?.name ?? "Wallet"} back={{ href: "/settings" }} current="settings">
      <LocalGate>
        {wallet !== undefined && me !== undefined ? (
          <Wallet key={wallet.id} wallet={wallet} meId={me.id} access={access} />
        ) : (
          <EmptyState
            title="This wallet isn't here"
            body="It may have been deleted, or you may have left it or been removed. Anyone who owned a deleted wallet can restore it in Settings."
            action={
              <Button asChild variant="soft" intent="brand" size="xl">
                <AppLink href="/settings">Back to settings</AppLink>
              </Button>
            }
          />
        )}
      </LocalGate>
    </AppShell>
  );
}

type Confirming = { kind: "remove"; member: MemberView } | { kind: "leave" } | { kind: "delete" } | undefined;

/**
 * Do `step` to a wallet, and resolve to whether it was done. Refused because
 * the wallet, or the person or invite in it, isn't there for you any more, it
 * says so in a toast: the sync that follows may take the page away. Any other
 * failure is thrown.
 */
async function change(step: () => Promise<unknown>): Promise<boolean> {
  try {
    await step();
    return true;
  } catch (error) {
    if (!isNotFound(error)) throw error;
    toast({
      intent: "danger",
      className: TOAST_FULL_WIDTH_CLASS,
      title: "That wasn't done",
      children: "Someone else has changed this wallet, or removed you from it.",
    });
    return false;
  }
}

function Member({
  wallet,
  member,
  meId,
  access,
  onRemove,
}: {
  wallet: WalletView;
  member: MemberView;
  meId: string;
  access: WriteAccess;
  onRemove: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const me = member.userId === meId;
  const canManage = wallet.role === "owner" && !me;
  const flip = async () => {
    setBusy(true);
    try {
      await change(() => walletActions.setRole(wallet.id, member.userId, member.role === "owner" ? "member" : "owner"));
    } catch (error) {
      toast({ intent: "danger", title: "Couldn't change the role", children: problemText(error) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className="flex items-center gap-3 px-4 py-3 @max-narrow:flex-wrap">
      <Avatar name={member.name} />
      <div className="min-w-0 flex-1">
        <p className="break-words font-medium">
          {member.name}
          {me && <span className="font-normal text-fg-subtle"> (you)</span>}
        </p>
        <p className="text-fg-subtle text-sm">{member.role === "owner" ? "Owner" : "Member"}</p>
      </div>
      {canManage && (
        <div className="flex flex-wrap items-center justify-end gap-1 @max-narrow:justify-start">
          <Button
            type="button"
            variant="soft"
            intent="neutral"
            size="lg"
            className={`${WRAP_LG} px-3`}
            disabled={!access.canChange || busy}
            loading={busy}
            onClick={() => void flip()}
          >
            {member.role === "owner" ? "Make member" : "Make owner"}
          </Button>
          <Button
            type="button"
            variant="ghost"
            intent="neutral"
            size="lg"
            className={`${WRAP_LG} px-3`}
            disabled={!access.canChange}
            onClick={onRemove}
            aria-label={`Remove ${member.name} from ${wallet.name}`}
          >
            Remove
          </Button>
        </div>
      )}
    </li>
  );
}

function Invites({ wallet, access }: { wallet: WalletView; access: WriteAccess }) {
  const invite = useAction();
  const [link, setLink] = useState<LinkResult>();
  const outstanding = useOutstandingInvites(wallet.id, access.canChange);
  const make = () =>
    invite.run(async () => {
      if (await change(async () => setLink(await walletActions.invite(wallet.id)))) void outstanding.reload();
    });
  const revoke = async (id: string) => {
    try {
      if (!(await change(() => outstanding.revoke(id)))) return;
      setLink(undefined);
      await outstanding.reload();
      toast({ title: "Invite revoked" });
    } catch (error) {
      toast({ intent: "danger", title: "Couldn't revoke the invite", children: problemText(error) });
    }
  };
  const waiting = outstanding.data ?? [];
  return (
    <div className="flex flex-col gap-3">
      <Button
        type="button"
        variant="soft"
        intent="brand"
        size="xl"
        className={`${WRAP_XL} rounded-xl px-3`}
        disabled={!access.canChange}
        loading={invite.busy}
        onClick={() => void make()}
      >
        Invite someone
      </Button>
      {invite.error !== undefined && <Message intent="danger">{invite.error}</Message>}
      {link !== undefined && <LinkBox label="Invite link" url={link.url} expiresAt={link.expiresAt} shareTitle={`Join ${wallet.name} on Tally`} />}
      {waiting.length > 0 && (
        <DataCard>
          <p className="px-4 py-3 font-medium text-sm">Invites not used yet</p>
          <ul className="flex flex-col divide-y divide-border-subtle">
            {waiting.map((row) => (
              <li key={row.id} className="flex items-center justify-between gap-3 py-1.5 pr-2 pl-4 @max-narrow:flex-wrap @max-narrow:gap-y-0">
                <span className="min-w-0 break-words text-fg-subtle text-sm">
                  From {row.createdByName}, until {formatUntil(row.expiresAt)}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  intent="neutral"
                  size="lg"
                  className={WRAP_LG}
                  disabled={!access.canChange}
                  onClick={() => void revoke(row.id)}
                >
                  Revoke
                </Button>
              </li>
            ))}
          </ul>
        </DataCard>
      )}
    </div>
  );
}

/** What you can see and do in one wallet. */
export function Wallet({ wallet, meId, access }: { wallet: WalletView; meId: string; access: WriteAccess }) {
  const navigate = useNavigate();
  const [confirming, setConfirming] = useState<Confirming>();
  /** Removing someone kills the unused invites, so each removal starts that part again: no link, and the list asked for anew. */
  const [removals, setRemovals] = useState(0);
  const owner = wallet.role === "owner";
  const onlyOwner = owner && wallet.members.filter((member) => member.role === "owner").length === 1;
  const alone = wallet.members.length === 1;
  const goBack = () => navigate({ to: "/settings", replace: true });
  return (
    <div className="flex flex-col gap-7">
      {access.changeReason !== undefined && <p className="px-1 text-fg-subtle text-sm">{access.changeReason}</p>}
      <Section title="People">
        <DataCard>
          <ul aria-label={`Members of ${wallet.name}`} className="flex flex-col divide-y divide-border-subtle">
            {wallet.members.map((member) => (
              <Member
                key={member.userId}
                wallet={wallet}
                member={member}
                meId={meId}
                access={access}
                onRemove={() => setConfirming({ kind: "remove", member })}
              />
            ))}
          </ul>
        </DataCard>
        {owner && <Invites key={removals} wallet={wallet} access={access} />}
        <p className="px-1 text-fg-subtle text-sm">
          Everyone here sees every card in the wallet, and can spend from it.{owner ? "" : " An owner can invite people."}
        </p>
      </Section>

      <Section title="This wallet">
        <DataCard>
          {owner && (
            <InlineName
              label="Wallet name"
              value={wallet.name}
              disabled={!access.canChange}
              onSave={(name) => change(() => walletActions.rename(wallet.id, name)).then(() => undefined)}
            />
          )}
          {!onlyOwner && (
            <ActionRow icon={<LeaveIcon size={20} />} label="Leave wallet" disabled={!access.canChange} onClick={() => setConfirming({ kind: "leave" })} />
          )}
          {owner && (
            <ActionRow icon={<BinIcon size={20} />} label="Delete wallet" disabled={!access.canChange} onClick={() => setConfirming({ kind: "delete" })} />
          )}
        </DataCard>
        {/* The server refuses an only owner (spec §3.7), so say what to do instead of offering it. */}
        {onlyOwner && !alone && <p className="px-1 text-fg-subtle text-sm">To leave, make someone else an owner first.</p>}
      </Section>

      {confirming?.kind === "remove" && (
        <ConfirmModal
          title={`Remove ${confirming.member.name}?`}
          confirm={`Remove ${confirming.member.name}`}
          onClose={() => setConfirming(undefined)}
          onConfirm={async () => {
            await change(() => walletActions.removeMember(wallet.id, confirming.member.userId));
            setRemovals((count) => count + 1);
          }}
        >
          <p>They'll stop seeing {wallet.name}'s cards from their next sync. Whatever is already on their devices stays there; Tally can't take that back.</p>
          <p>Invites to {wallet.name} not used yet will stop working.</p>
        </ConfirmModal>
      )}
      {confirming?.kind === "leave" && (
        <ConfirmModal
          title={`Leave ${wallet.name}?`}
          confirm="Leave wallet"
          onClose={() => setConfirming(undefined)}
          onConfirm={async () => {
            if (await change(() => walletActions.leave(wallet.id))) void goBack();
          }}
        >
          <p>Its cards leave this device at the next sync. An owner can invite you back.</p>
        </ConfirmModal>
      )}
      {confirming?.kind === "delete" && (
        <ConfirmModal
          title={`Delete ${wallet.name}?`}
          confirm={`Delete ${wallet.name}`}
          onClose={() => setConfirming(undefined)}
          onConfirm={async () => {
            if (!(await change(() => walletActions.remove(wallet.id)))) return;
            showUndoToast(`${wallet.name} deleted`, () => void restoreDeletedWallet(wallet));
            void goBack();
          }}
        >
          <p>Every card in it goes too, for everyone in it. Any of its owners can restore it in Settings.</p>
        </ConfirmModal>
      )}
    </div>
  );
}

import { Badge } from "@sixthshift/design-system/badge";
import { Button } from "@sixthshift/design-system/button";
import { Message } from "@sixthshift/design-system/message";
import { toast } from "@sixthshift/design-system/overlay";
import { TextInput } from "@sixthshift/design-system/text-input";
import { useEffect, useId, useRef, useState } from "react";
import type { WriteAccess } from "../../../client/access";
import { isNotFound } from "../../../client/online";
import { problemText } from "../../../client/problem";
import { type LinkResult, useAction, useOutstandingInvites, walletActions } from "../../../client/settings";
import { showUndoToast } from "../../../components/card/entryToast";
import { SMALL_BADGE } from "../../../components/card/StatusBadge";
import { TOAST_FULL_WIDTH_CLASS } from "../../../components/shell/AppShell";
import { DataCard, Section } from "../../../components/shell/Section";
import { ConfirmModal } from "../../../components/ui/ConfirmModal";
import { WRAP_LG, WRAP_XL } from "../../../components/ui/narrow";
import type { MemberView, WalletView } from "../../../domain/wallet";
import { DeletedWallets, restoreDeletedWallet } from "./DeletedWallets";
import { InlineName } from "./InlineName";
import { formatUntil, LinkBox } from "./LinkBox";

type Confirming = { kind: "remove"; member: MemberView } | { kind: "leave" } | { kind: "delete" } | undefined;

const ROLE_WORDS = { owner: "Owner", member: "Member" } as const;

/**
 * Do `step` to a wallet, and resolve to whether it was done. Refused because
 * the wallet, or the person or invite in it, isn't there for you any more, it
 * says so in a toast: the sync that follows may take the panel away. Any other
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

function MemberRow({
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
    <li className="flex flex-col gap-2 px-4 py-3">
      <div className="flex items-center justify-between gap-3 @max-narrow:flex-wrap @max-narrow:gap-y-1">
        <span className="min-w-0 break-words font-medium">
          {member.name}
          {me && <span className="font-normal text-fg-subtle"> (you)</span>}
        </span>
        <Badge variant={member.role === "owner" ? "soft" : "outline"} intent="neutral" size="sm" className={SMALL_BADGE}>
          {ROLE_WORDS[member.role]}
        </Badge>
      </div>
      {canManage && (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            intent="neutral"
            size="lg"
            className={WRAP_LG}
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
            className={WRAP_LG}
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
    <div className="flex flex-col gap-3 px-4 py-3">
      <Button
        type="button"
        variant="outline"
        intent="neutral"
        size="xl"
        className={`${WRAP_XL} px-3`}
        disabled={!access.canChange}
        loading={invite.busy}
        onClick={() => void make()}
      >
        Invite someone
      </Button>
      {invite.error !== undefined && <Message intent="danger">{invite.error}</Message>}
      {link !== undefined && <LinkBox label="Invite link" url={link.url} expiresAt={link.expiresAt} shareTitle={`Join ${wallet.name} on Tally`} />}
      {waiting.length > 0 && (
        <div className="flex flex-col gap-1">
          <p className="font-medium text-sm">Invites not used yet</p>
          <ul className="flex flex-col divide-y divide-border-subtle">
            {waiting.map((row) => (
              <li key={row.id} className="flex items-center justify-between gap-3 py-1.5 @max-narrow:flex-wrap @max-narrow:gap-y-0">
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
        </div>
      )}
    </div>
  );
}

function WalletPanel({
  wallet,
  meId,
  access,
  onGoing,
}: {
  wallet: WalletView;
  meId: string;
  access: WriteAccess;
  /** You are deleting or leaving it, so this panel is about to go. */
  onGoing: () => void;
}) {
  const [confirming, setConfirming] = useState<Confirming>();
  /** Removing someone kills the unused invites, so each removal starts that part again: no link, and the list asked for anew. */
  const [removals, setRemovals] = useState(0);
  const owner = wallet.role === "owner";
  const onlyOwner = owner && wallet.members.filter((member) => member.role === "owner").length === 1;
  const remove = async () => {
    onGoing();
    if (await change(() => walletActions.remove(wallet.id))) showUndoToast(`${wallet.name} deleted`, () => void restoreDeletedWallet(wallet));
  };
  const others = wallet.members.filter((member) => member.userId !== meId).length;
  return (
    <article aria-label={wallet.name}>
      <DataCard>
        <InlineName
          heading
          label="Wallet name"
          value={wallet.name}
          description={others === 0 ? "Just you" : `You and ${others} ${others === 1 ? "other" : "others"}`}
          disabled={!access.canChange}
          onSave={owner ? (name) => change(() => walletActions.rename(wallet.id, name)).then(() => undefined) : undefined}
        />
        <ul aria-label={`Members of ${wallet.name}`} className="flex flex-col divide-y divide-border-subtle">
          {wallet.members.map((member) => (
            <MemberRow
              key={member.userId}
              wallet={wallet}
              member={member}
              meId={meId}
              access={access}
              onRemove={() => setConfirming({ kind: "remove", member })}
            />
          ))}
        </ul>
        {owner && <Invites key={removals} wallet={wallet} access={access} />}
        <div className="flex flex-wrap items-center gap-2 px-4 py-3">
          {/* The server refuses an only owner (spec §3.7), so say what to do instead of offering it. */}
          {onlyOwner && others > 0 && <p className="w-full text-fg-subtle text-sm">To leave, make someone else an owner first.</p>}
          {!onlyOwner && (
            <Button
              type="button"
              variant="ghost"
              intent="neutral"
              size="lg"
              className={WRAP_LG}
              disabled={!access.canChange}
              onClick={() => setConfirming({ kind: "leave" })}
            >
              Leave wallet
            </Button>
          )}
          {owner && (
            <Button
              type="button"
              variant="ghost"
              intent="neutral"
              size="lg"
              className={WRAP_LG}
              disabled={!access.canChange}
              onClick={() => setConfirming({ kind: "delete" })}
            >
              Delete wallet
            </Button>
          )}
        </div>
      </DataCard>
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
          <p>They'll stop seeing {wallet.name}'s cards from their next sync. Whatever is already on their phone stays there; Tally can't take that back.</p>
          <p>Invites to {wallet.name} not used yet will stop working.</p>
        </ConfirmModal>
      )}
      {confirming?.kind === "leave" && (
        <ConfirmModal
          title={`Leave ${wallet.name}?`}
          confirm="Leave wallet"
          onClose={() => setConfirming(undefined)}
          onConfirm={async () => {
            onGoing();
            await change(() => walletActions.leave(wallet.id));
          }}
        >
          <p>Its cards leave this phone at the next sync. An owner can invite you back.</p>
        </ConfirmModal>
      )}
      {confirming?.kind === "delete" && (
        <ConfirmModal title={`Delete ${wallet.name}?`} confirm={`Delete ${wallet.name}`} onClose={() => setConfirming(undefined)} onConfirm={remove}>
          <p>Every card in it goes too, for everyone in it. Any of its owners can restore it in Settings.</p>
        </ConfirmModal>
      )}
    </article>
  );
}

function NewWallet({ access }: { access: WriteAccess }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | undefined>();
  const id = useId();
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={async (event) => {
        event.preventDefault();
        setBusy(true);
        setProblem(undefined);
        try {
          await walletActions.create(name);
          toast({ title: `${name.trim()} made` });
          setName("");
        } catch (error) {
          setProblem(problemText(error));
        } finally {
          setBusy(false);
        }
      }}
    >
      <label htmlFor={id} className="px-1 font-medium text-sm">
        New wallet
      </label>
      <div className="flex gap-2">
        <TextInput
          id={id}
          className="h-11 flex-1 text-base"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Such as Work"
          maxLength={80}
          disabled={!access.canChange}
        />
        <Button
          type="submit"
          variant="outline"
          intent="neutral"
          size="lg"
          className={WRAP_LG}
          disabled={!access.canChange || busy || name.trim() === ""}
          loading={busy}
        >
          Create
        </Button>
      </div>
      {problem !== undefined && (
        <p role="alert" className="px-1 text-fg-danger text-sm">
          {problem}
        </p>
      )}
    </form>
  );
}

/** Settings › Wallets (spec §3.7, §3.8): members and roles, invites, rename, leave, delete, restore. Read from the local copy, changed online. */
export function Wallets({ wallets, meId, access }: { wallets: readonly WalletView[]; meId: string; access: WriteAccess }) {
  const intro = useRef<HTMLParagraphElement>(null);
  /** The wallet you last chose to delete or leave. */
  const going = useRef<string>(undefined);
  // From "Go to wallets", or a reload there.
  useEffect(() => {
    if (window.location.hash !== `#${intro.current?.id}`) return;
    intro.current?.focus({ preventScroll: true });
    intro.current?.scrollIntoView();
  }, []);
  // Its panel goes at the sync after, and the button that had focus with it. Without scrolling: the message about it is on screen.
  useEffect(() => {
    if (going.current === undefined || wallets.some((wallet) => wallet.id === going.current)) return;
    going.current = undefined;
    if (document.activeElement === null || document.activeElement === document.body) intro.current?.focus({ preventScroll: true });
  }, [wallets]);
  return (
    <Section title="Wallets">
      {/* The margin clears the top bar and leaves the section's title in view. */}
      <p id="wallets" ref={intro} tabIndex={-1} className="scroll-mt-[calc(6rem+env(safe-area-inset-top))] px-1 text-fg-subtle text-sm outline-hidden">
        Everyone in a wallet sees all its cards. Owners can invite people and manage the wallet.
      </p>
      {access.changeReason !== undefined && <p className="px-1 text-fg-subtle text-sm">{access.changeReason}</p>}
      <div className="flex flex-col gap-4">
        {wallets.map((wallet) => (
          <WalletPanel
            key={wallet.id}
            wallet={wallet}
            meId={meId}
            access={access}
            onGoing={() => {
              going.current = wallet.id;
            }}
          />
        ))}
        <NewWallet access={access} />
        {/* Keyed, so a list fetched for one person is never shown to the next. */}
        <DeletedWallets key={meId} canChange={access.canChange} onRestored={() => intro.current?.focus()} />
      </div>
    </Section>
  );
}

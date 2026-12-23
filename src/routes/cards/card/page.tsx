import { Button } from "@sixthshift/design-system/button";
import { toast } from "@sixthshift/design-system/overlay";
import { cn } from "@sixthshift/design-system/utils";
import { useNavigate } from "@tanstack/react-router";
import { type ReactNode, useId, useMemo, useState } from "react";
import { useWriteAccess } from "../../../client/access";
import { archiveCard, photoUrl, usePinReveal } from "../../../client/cards";
import { type HistoryRow, useCard, useSnapshot } from "../../../client/data";
import { CARD_GONE, problemText } from "../../../client/problem";
import { FullScreenBarcode } from "../../../components/barcode/FullScreenBarcode";
import { showUndoToast } from "../../../components/card/entryToast";
import { HistoryList } from "../../../components/card/HistoryList";
import { SpendSheet } from "../../../components/card/SpendSheet";
import { cardTone } from "../../../components/card/tone";
import { AppShell, BAR_ICON } from "../../../components/shell/AppShell";
import { LocalGate } from "../../../components/shell/LocalGate";
import { ActionRow, DataCard, Section } from "../../../components/shell/Section";
import { useWide } from "../../../components/shell/useWide";
import { AppLink } from "../../../components/ui/AppLink";
import { ConfirmModal } from "../../../components/ui/ConfirmModal";
import { ArchiveIcon, BinIcon, CheckBalanceIcon, ExternalIcon, MoveIcon, PencilIcon, PlusIcon, ReceiptIcon } from "../../../components/ui/icons";
import { WRAP_XL } from "../../../components/ui/narrow";
import type { CardWithBalance } from "../../../domain/card";
import { balanceOf } from "../../../domain/ledger";
import { formatCents } from "../../../lib/money";
import { MissingCard } from "../components/MissingCard";
import { restoreDeleted } from "../components/restore";
import { CardHero, PayPanel } from "./components/CardFace";
import { DeleteCardModal, MoveCardModal } from "./components/ManageModals";
import { PinRow } from "./components/PinRow";
import { useBalanceCheckReturn } from "./components/useBalanceCheckReturn";
import { useEntrySheet } from "./components/useEntrySheet";
import { useHistoryUndo } from "./components/useHistoryUndo";
import { Route } from "./route";

export function CardPage() {
  const { id } = Route.useParams();
  // Keyed, so nothing on one card's page, a revealed PIN above all, is ever carried to another's.
  return <CardScreen key={id} id={id} />;
}

function CardScreen({ id }: { id: string }) {
  const card = useCard(id);
  const { status, wallets } = useSnapshot();
  const access = useWriteAccess();
  const wide = useWide();
  const pin = usePinReveal(id);
  const [fullScreen, setFullScreen] = useState(false);
  // Paying is over, or the phone is going away: the PIN goes with the barcode.
  const closeBarcode = () => {
    setFullScreen(false);
    pin.hide();
  };
  const sheet = useEntrySheet(card, () => {
    if (fullScreen) closeBarcode();
  });
  // The primary action: Log spend, except on a used-up card, where the likely
  // job is telling Tally what the retailer says is really on it.
  const primary = card?.status === "empty" ? "check" : "spend";
  const missing = status === "ready" && card === undefined;
  const editReasonId = useId();
  const pinRow = card?.hasPin ? <PinRow pin={pin} access={access} /> : undefined;
  // The same button, with the same reason when it's off, on the page and on the full-screen barcode.
  const primaryAction = (
    <div className="flex w-full flex-col gap-1.5">
      {!access.canLog && <p className="text-center text-fg-subtle text-sm">{access.logReason}</p>}
      <Button
        type="button"
        variant="solid"
        intent={access.canLog ? "brand" : "neutral"}
        size="xl"
        className="w-full"
        disabled={!access.canLog}
        onClick={() => sheet.open(primary)}
      >
        {primary === "check" ? "Check balance" : "Log spend"}
      </Button>
    </div>
  );

  return (
    <AppShell
      title={card?.merchant ?? (missing ? "Card" : "")}
      back={{ href: card !== undefined && card.status !== "active" && card.status !== "expiring" ? "/archive" : "/" }}
      actions={
        card === undefined ? undefined : access.canChange ? (
          <AppLink href={`/cards/${card.id}/edit`} aria-label="Edit card" className={BAR_ICON}>
            <PencilIcon size={20} />
          </AppLink>
        ) : (
          // Offline or signed out: still there, so it's clear editing exists, but
          // dimmed. aria-disabled rather than disabled keeps it focusable, and a
          // tap says why it's off.
          <button
            type="button"
            aria-label="Edit card"
            aria-disabled="true"
            aria-describedby={editReasonId}
            onClick={() => toast({ title: "Can't edit this card now", children: access.changeReason })}
            className={cn(BAR_ICON, "cursor-not-allowed opacity-50 hover:bg-transparent")}
          >
            <PencilIcon size={20} />
            <span id={editReasonId} className="sr-only">
              {access.changeReason}
            </span>
          </button>
        )
      }
      tone={card && cardTone(card.merchant, card.status)}
      hero={
        card && (
          <CardHero
            card={card}
            walletName={wallets.length > 1 ? wallets.find((wallet) => wallet.id === card.walletId)?.name : undefined}
            canChange={access.canChange}
          />
        )
      }
      current="cards"
      wide
      actionBar={card === undefined || wide ? undefined : primaryAction}
    >
      <LocalGate>
        {card === undefined ? (
          <MissingCard />
        ) : (
          <CardBody
            card={card}
            onEntry={sheet.open}
            primary={primary}
            onExpand={() => setFullScreen(true)}
            pinRow={pinRow}
            primaryAction={wide ? primaryAction : undefined}
          />
        )}
      </LocalGate>
      {card !== undefined && card.number !== null && card.barcode !== "none" && (
        <FullScreenBarcode
          open={fullScreen}
          onClose={closeBarcode}
          format={card.barcode}
          value={card.number}
          merchant={card.merchant}
          balanceCents={card.balanceCents}
          currency={card.currency}
          status={card.status}
        >
          {pinRow !== undefined && <div className="rounded-xl border border-border-subtle landscape:min-w-76">{pinRow}</div>}
          {primaryAction}
        </FullScreenBarcode>
      )}
      {card !== undefined && (
        <SpendSheet
          open={sheet.kind !== null}
          kind={sheet.kind ?? "spend"}
          onSave={(entry) => void sheet.save(entry)}
          onCancel={sheet.close}
          balanceCents={card.balanceCents}
          currency={card.currency}
          problem={sheet.problem}
          busy={sheet.busy}
        />
      )}
    </AppShell>
  );
}

/** What undoing a balance check leaves (spec §3.4), from the rows as they are now: a sync can change the answer while it's on screen. */
function UndoneCheckResult({ card, rows, undoing }: { card: CardWithBalance; rows: readonly HistoryRow[]; undoing: string }) {
  const left = rows.filter((row) => row.id !== undoing);
  const amount = <span className="whitespace-nowrap tabular-nums">{formatCents(balanceOf(left), card.currency)}</span>;
  if (left.some((row) => row.kind === "check" && !row.voided)) return <p>The balance will be {amount}.</p>;
  // Expired, or archived by hand: a new check wouldn't bring it back.
  const staysArchived = card.status === "expired" || card.status === "archived";
  return (
    <p>
      There's no other check to work from. The card will show {amount}
      {staysArchived ? "" : " in the archive"} until someone records one.
    </p>
  );
}

const SECONDARY = {
  spend: { words: "Log spend", Icon: ReceiptIcon },
  topup: { words: "Top up", Icon: PlusIcon },
  check: { words: "Check balance", Icon: CheckBalanceIcon },
} as const;

function CardBody({
  card,
  onEntry,
  primary,
  onExpand,
  pinRow,
  primaryAction,
}: {
  card: CardWithBalance;
  onEntry: (kind: "spend" | "topup" | "check") => void;
  primary: "spend" | "check";
  onExpand: () => void;
  pinRow: ReactNode;
  /** Drawn here on a wide window. On a phone it is the bar under the thumb. */
  primaryAction: ReactNode;
}) {
  const { me, wallets, entriesFor, audits } = useSnapshot();
  const access = useWriteAccess();
  const navigate = useNavigate();
  const [modal, setModal] = useState<"move" | "delete" | null>(null);
  const [archiving, setArchiving] = useState(false);
  const historyUndo = useHistoryUndo(card.id);
  const leaveForBalanceCheck = useBalanceCheckReturn({
    number: card.number,
    merchant: card.merchant,
    canLog: access.canLog,
    onReturn: () => onEntry("check"),
  });
  const rows = entriesFor(card.id);
  const cardAudits = useMemo(() => audits.filter((audit) => audit.cardId === card.id), [audits, card.id]);
  const archived = card.archivedAt !== null;
  const secondary = primary === "check" ? (["spend", "topup"] as const) : (["topup", "check"] as const);

  const toggleArchive = async () => {
    setArchiving(true);
    try {
      await archiveCard(card.id, !archived);
      toast({ title: archived ? `${card.merchant} is back with your cards` : `${card.merchant} archived` });
    } catch (error) {
      toast({ intent: "danger", title: archived ? "Couldn't unarchive" : "Couldn't archive", children: problemText(error, CARD_GONE) });
    } finally {
      setArchiving(false);
    }
  };

  return (
    // Two columns where there is room: paying, then what has happened and the rest.
    <div className="flex flex-col gap-6 lg:grid lg:grid-cols-[26rem_minmax(0,1fr)] lg:items-start lg:gap-12">
      <div className="flex flex-col gap-6 lg:gap-4">
        <PayPanel card={card} onExpand={onExpand} online={access.online} pinRow={pinRow} />
        {primaryAction}

        <div className="flex flex-col gap-1">
          <div className="grid grid-cols-2 gap-2.5 @max-narrow:grid-cols-1">
            {secondary.map((kind) => {
              const { words, Icon } = SECONDARY[kind];
              return (
                <Button
                  key={kind}
                  type="button"
                  variant="soft"
                  intent="brand"
                  size="xl"
                  className={`${WRAP_XL} rounded-xl px-2 [&_svg]:size-5`}
                  disabled={!access.canLog}
                  onClick={() => onEntry(kind)}
                >
                  <Icon />
                  {words}
                </Button>
              );
            })}
          </div>
          {card.balanceUrl !== null && (
            <a
              href={card.balanceUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={leaveForBalanceCheck}
              className="flex min-h-11 items-center justify-center gap-1.5 rounded-md font-medium text-fg-brand text-sm underline-offset-2 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-focus-ring"
            >
              Check the balance on {card.merchant}'s site
              <ExternalIcon size={16} />
              <span className="sr-only">(opens in a new tab{card.number !== null ? ", and copies the card number to paste there" : ""})</span>
            </a>
          )}
        </div>
      </div>
      {/* Clear of the card's colour, which the panel beside it rises over. */}
      <div className="flex flex-col gap-6 lg:pt-18">
        {card.notes !== null && (
          <Section title="Notes">
            <DataCard className="px-4 py-3">
              <p className="whitespace-pre-line break-words">{card.notes}</p>
            </DataCard>
          </Section>
        )}

        {card.photos.length > 0 && (
          <Section title="Photos">
            {access.online && !access.signedOut ? (
              <div className="grid grid-cols-2 gap-3">
                {card.photos.map((photo) => (
                  <a
                    key={photo.id}
                    href={photoUrl(photo.id)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block overflow-hidden rounded-xl border border-border-subtle focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-focus-ring"
                  >
                    <img
                      src={photoUrl(photo.id)}
                      alt={`${photo.side === "front" ? "Front" : "Back"} of the card`}
                      className="aspect-[1.586] w-full object-cover"
                    />
                  </a>
                ))}
              </div>
            ) : (
              <p className="px-1 text-fg-subtle text-sm">Photos need {access.signedOut ? "you signed in" : "a connection"}.</p>
            )}
          </Section>
        )}

        <Section title="History">
          <DataCard className="px-4">
            <HistoryList rows={rows} audits={cardAudits} meId={me?.id} currency={card.currency} onUndo={historyUndo.request} undoDisabled={!access.canLog} />
          </DataCard>
        </Section>

        <Section title="Manage">
          {access.changeReason !== undefined && <p className="px-1 text-fg-subtle text-sm">{access.changeReason}</p>}
          <DataCard>
            {wallets.length > 1 && (
              <ActionRow icon={<MoveIcon size={20} />} label="Move to another wallet" disabled={!access.canChange} onClick={() => setModal("move")} />
            )}
            <ActionRow
              icon={<ArchiveIcon size={20} />}
              label={archived ? "Unarchive" : "Archive"}
              disabled={!access.canChange}
              busy={archiving}
              onClick={() => void toggleArchive()}
            />
            <ActionRow icon={<BinIcon size={20} />} label="Delete card" disabled={!access.canChange} onClick={() => setModal("delete")} />
          </DataCard>
        </Section>
      </div>

      {modal === "delete" && (
        <DeleteCardModal
          card={card}
          onClose={() => setModal(null)}
          onDeleted={() => {
            setModal(null);
            showUndoToast(`${card.merchant} deleted`, () => void restoreDeleted(card));
            void navigate({ to: "/", replace: true });
          }}
        />
      )}
      {historyUndo.confirming !== undefined && (
        <ConfirmModal
          title={historyUndo.confirming.starting ? "Undo the starting balance?" : "Undo this balance check?"}
          confirm={historyUndo.confirming.starting ? "Undo starting balance" : "Undo balance check"}
          onClose={historyUndo.cancel}
          onConfirm={historyUndo.confirm}
        >
          <UndoneCheckResult card={card} rows={rows} undoing={historyUndo.confirming.id} />
        </ConfirmModal>
      )}
      {modal === "move" && (
        <MoveCardModal
          card={card}
          wallets={wallets}
          onClose={() => setModal(null)}
          onMoved={(to) => {
            setModal(null);
            toast({ title: `Moved to ${to.name}` });
          }}
        />
      )}
    </div>
  );
}

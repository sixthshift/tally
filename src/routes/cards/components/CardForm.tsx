import { Button } from "@sixthshift/design-system/button";
import { Card } from "@sixthshift/design-system/card";
import { FormField } from "@sixthshift/design-system/form-field";
import { Message } from "@sixthshift/design-system/message";
import { Select } from "@sixthshift/design-system/select";
import { Switch } from "@sixthshift/design-system/switch";
import { TextInput } from "@sixthshift/design-system/text-input";
import { Textarea } from "@sixthshift/design-system/textarea";
import { ToggleGroup } from "@sixthshift/design-system/toggle-group";
import { type ReactNode, useId, useState } from "react";
import { Barcode } from "../../../components/barcode/Barcode";
import { CardPreview } from "../../../components/card/CardRow";
import { ChevronRightIcon, EyeIcon, EyeOffIcon } from "../../../components/ui/icons";
import { STACK_CHOICES } from "../../../components/ui/narrow";
import { BARCODES, type Barcode as BarcodeKind, type CardWithBalance, type Expiry } from "../../../domain/card";
import { cardStatus, daysToExpiry } from "../../../domain/ledger";
import type { WalletView } from "../../../domain/wallet";
import { isDateOnly, toDateOnly } from "../../../lib/dates";
import { parseDollars } from "../../../lib/money";
import { type CardFormErrors, type CardFormValues, WALLET_GONE } from "./formRules";
import { type PhotoChanges, PhotoFields } from "./PhotoFields";

const BARCODE_OPTIONS: { value: BarcodeKind; label: string }[] = [
  { value: "code128", label: "Code 128" },
  { value: "qr", label: "QR" },
  { value: "ean13", label: "EAN-13" },
  { value: "none", label: "None" },
];

const EXPIRY_OPTIONS: { value: Expiry; label: string }[] = [
  { value: "date", label: "Has a date" },
  { value: "none", label: "No expiry" },
  { value: "unknown", label: "Not sure" },
];

// 44px tap targets for the switch (spec §10). The design system's switch is
// a 36 by 20px pill: its hit area reaches 4px beyond it at the sides and 12px
// above and below, 44px each way, and its label fills a 44px row, so a tap
// anywhere on the line toggles it.
const SWITCH_TARGET = "relative before:absolute before:-inset-x-1 before:-inset-y-3 before:content-['']";
const SWITCH_ROW = "min-h-11 [&>label]:flex [&>label]:min-h-11 [&>label]:flex-1 [&>label]:cursor-pointer [&>label]:items-center";

export type CardFormProps = {
  mode: "add" | "edit";
  initial: CardFormValues;
  /** The card being edited: its photos and whether it has a PIN. */
  card?: CardWithBalance;
  wallets: readonly WalletView[];
  merchants: readonly string[];
  /** Turns the values into a request, or says what's wrong with them. Resolves to a problem to show, or nothing when it worked. */
  onSubmit: (values: CardFormValues, photos: PhotoChanges) => Promise<{ errors?: CardFormErrors; problem?: string } | undefined>;
  submitLabel: string;
  /** Why saving is off right now (offline, signed out), shown above the button. */
  blockedReason?: string;
  /** Photos can be shown (they need a connection). */
  online: boolean;
};

const INPUT = "h-12 text-base";
const GROUP = "flex flex-col gap-5 rounded-xl border-border-subtle p-5";
/** Three or four choices sharing one full-width row of 44px targets, or a column of them. */
const CHOICES = `w-full [&>*]:h-11 [&>*]:flex-1 [&>*]:px-1 ${STACK_CHOICES}`;

function feedback(message: string | undefined) {
  return message === undefined ? undefined : { intent: "danger" as const, message };
}

/**
 * Add card and Edit card (spec §3.2, §3.4): one screen, headed by the card
 * itself, which takes shape as it's typed. What it is and what's on it come
 * first, then what the till needs, then the rarely-needed fields folded away.
 */
export function CardForm({ mode, initial, card, wallets, merchants, onSubmit, submitLabel, blockedReason, online }: CardFormProps) {
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<CardFormErrors>({});
  const [problem, setProblem] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [photos, setPhotos] = useState<PhotoChanges>({ add: {}, remove: [] });
  const [showPin, setShowPin] = useState(false);
  // The chosen wallet can go while they type. Ask, and never put another in its place. With none left, the page blocks saving.
  const walletGone = mode === "add" && wallets.length > 0 && !wallets.some((wallet) => wallet.id === values.walletId);
  // Once asked, the question stays: answering it mustn't take the field away.
  const [walletAsked, setWalletAsked] = useState(false);
  if (walletGone && !walletAsked) setWalletAsked(true);
  const listId = useId();
  const hasMore = initial.label !== "" || initial.balanceUrl !== "" || initial.notes !== "" || (card?.photos.length ?? 0) > 0;

  const set = <K extends keyof CardFormValues>(key: K, value: CardFormValues[K]) => {
    setValues((current) => ({ ...current, [key]: value }));
    if (errors[key] !== undefined) setErrors((current) => ({ ...current, [key]: undefined }));
  };

  const submit = async () => {
    if (busy || blockedReason !== undefined) return;
    setBusy(true);
    setProblem(undefined);
    try {
      const result = await onSubmit(walletGone ? { ...values, walletId: "" } : values, photos);
      if (result?.errors) {
        setErrors(result.errors);
        // Take the person to the first field that needs them.
        const first = Object.keys(result.errors)[0];
        if (first !== undefined) {
          const controls = ["input", "textarea", '[role="radio"][tabindex="0"]', '[role="combobox"]'].map((control) => `[data-field="${first}"] ${control}`);
          document.querySelector<HTMLElement>(controls.join(", "))?.focus();
        }
      }
      if (result?.problem) setProblem(result.problem);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      noValidate
      // The card stays in view beside its form where there is room.
      className="flex flex-col gap-4 lg:grid lg:grid-cols-[22rem_minmax(0,36rem)] lg:items-start lg:gap-x-10"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      {/* Said first, before anything is typed that can't be saved yet. */}
      {blockedReason !== undefined && (
        <Message intent="warning" className="lg:col-span-2">
          {blockedReason}
        </Message>
      )}
      <Preview values={values} card={card} />
      <div className="flex min-w-0 flex-col gap-4">
        <Card size="lg" className={GROUP}>
          <FormField label="Shop" required feedback={feedback(errors.merchant)} data-field="merchant">
            <TextInput
              // Chrome draws a dropdown arrow on any input with a datalist; the suggestions appear as you type without it.
              className={`${INPUT} [&::-webkit-calendar-picker-indicator]:hidden`}
              value={values.merchant}
              onChange={(event) => set("merchant", event.target.value)}
              list={listId}
              autoComplete="off"
              autoCapitalize="words"
              maxLength={80}
              placeholder="Such as Myer"
            />
          </FormField>
          <datalist id={listId}>
            {merchants.map((merchant) => (
              <option key={merchant} value={merchant} />
            ))}
          </datalist>

          {mode === "add" && (
            <FormField label="Balance" required feedback={feedback(errors.balance)} data-field="balance">
              <TextInput
                className={`${INPUT} tabular-nums`}
                value={values.balance}
                onChange={(event) => set("balance", event.target.value)}
                inputMode="decimal"
                autoComplete="off"
                placeholder="0.00"
                iconLeft={<span className="text-fg-subtle">$</span>}
              />
            </FormField>
          )}

          <FormField label="Expiry" required feedback={feedback(errors.expiry)} data-field="expiry">
            <ToggleGroup
              type="single"
              appearance="segmented"
              variant="outline"
              size="lg"
              // A <label> can't name a radiogroup, so it carries the name itself.
              aria-label="Expiry"
              options={EXPIRY_OPTIONS}
              value={values.expiry}
              onValueChange={(value) => {
                set("expiry", value as Expiry);
                setErrors((current) => ({ ...current, expiresOn: undefined }));
              }}
              className={CHOICES}
            />
          </FormField>
          {values.expiry === "date" && (
            <FormField
              label="Expiry date"
              required
              description="Only a month on the card? Use its last day, unless the card says otherwise. A period, such as 3 years, counts from the day it was bought."
              feedback={feedback(errors.expiresOn)}
              data-field="expiresOn"
            >
              <TextInput className={INPUT} type="date" value={values.expiresOn} onChange={(event) => set("expiresOn", event.target.value)} />
            </FormField>
          )}

          {mode === "add" && (wallets.length > 1 || (walletAsked && wallets.length > 0)) && (
            <FormField
              label="Wallet"
              description="Everyone in it sees the card."
              feedback={feedback(walletGone ? WALLET_GONE : undefined)}
              data-field="walletId"
            >
              <Select
                value={walletGone ? "" : values.walletId}
                placeholder="Choose a wallet"
                onValueChange={(value) => set("walletId", value)}
                options={wallets.map((wallet) => ({ value: wallet.id, label: wallet.name }))}
                className="[&>button]:h-12 @max-narrow:[&>button]:h-auto @max-narrow:[&>button]:min-h-12 @max-narrow:[&_.truncate]:whitespace-normal @max-narrow:[&_.truncate]:wrap-anywhere @max-narrow:[&_.truncate]:text-left"
              />
            </FormField>
          )}
        </Card>

        <Card size="lg" className={GROUP}>
          <FormField label="Card number" description="Leave it empty for a voucher with no number." feedback={feedback(errors.number)} data-field="number">
            <TextInput
              className={`${INPUT} font-mono tabular-nums tracking-wide`}
              value={values.number}
              onChange={(event) => set("number", event.target.value)}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="characters"
              spellCheck={false}
            />
          </FormField>

          {/* Nothing to choose until there's a number to draw. */}
          {values.number.trim() !== "" && (
            <div className="flex flex-col gap-2">
              <span id={`${listId}-barcode`} className="font-medium text-sm">
                Barcode
              </span>
              <BarcodePreview format={values.barcode} number={values.number} />
              <ToggleGroup
                type="single"
                appearance="segmented"
                variant="outline"
                size="lg"
                aria-labelledby={`${listId}-barcode`}
                options={BARCODE_OPTIONS}
                value={values.barcode}
                onValueChange={(value) => (BARCODES as readonly string[]).includes(value) && set("barcode", value as BarcodeKind)}
                className={CHOICES}
              />
            </div>
          )}

          <FormField
            label={mode === "edit" && card?.hasPin ? "New PIN" : "PIN"}
            description={mode === "edit" && card?.hasPin ? "Leave empty to keep the PIN it has." : "If it has one. Never kept on the device."}
            feedback={feedback(errors.pin)}
            data-field="pin"
          >
            <TextInput
              className={`${INPUT} font-mono`}
              type={showPin ? "text" : "password"}
              value={values.pin}
              onChange={(event) => set("pin", event.target.value)}
              disabled={values.removePin}
              autoComplete="off"
              inputMode="numeric"
              maxLength={16}
              iconRight={
                <button
                  type="button"
                  onClick={() => setShowPin((shown) => !shown)}
                  aria-label={showPin ? "Hide PIN" : "Show PIN"}
                  aria-pressed={showPin}
                  className="-mr-2 flex size-11 cursor-pointer items-center justify-center rounded-md text-fg-subtle hover:text-fg-normal focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-focus-ring"
                >
                  {showPin ? <EyeOffIcon size={18} /> : <EyeIcon size={18} />}
                </button>
              }
            />
          </FormField>
          {mode === "edit" && card?.hasPin && (
            <Switch
              checked={values.removePin}
              onCheckedChange={(checked) => set("removePin", checked)}
              label="Remove the PIN"
              className={SWITCH_TARGET}
              labelClassName={SWITCH_ROW}
            />
          )}
        </Card>

        <details open={hasMore || undefined} className="group">
          <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-xl border border-border-subtle bg-bg-normal px-4 py-2.5 font-medium transition-colors hover:bg-bg-subtle-hovered focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-focus-ring [&::-webkit-details-marker]:hidden">
            <span className="min-w-0 flex-1">
              <span className="sr-only">More: </span>Label, notes, photos, balance link
            </span>
            <span className="shrink-0 text-fg-subtle transition-transform group-open:rotate-90">
              <ChevronRightIcon size={18} />
            </span>
          </summary>
          <Card size="lg" className={`mt-3 ${GROUP}`}>
            <FormField label="Label" description="Such as “Birthday from Mum”." feedback={feedback(errors.label)} data-field="label">
              <TextInput className={INPUT} value={values.label} onChange={(event) => set("label", event.target.value)} maxLength={80} autoComplete="off" />
            </FormField>
            <FormField label="Notes" description="Such as “works at all Westfield stores”." feedback={feedback(errors.notes)} data-field="notes">
              <Textarea className="min-h-24 text-base" value={values.notes} onChange={(event) => set("notes", event.target.value)} maxLength={1000} rows={3} />
            </FormField>
            <PhotoFields existing={card?.photos ?? []} changes={photos} onChange={setPhotos} online={online} />
            <FormField
              label="Balance-check link"
              description="The shop's own page for checking the balance."
              feedback={feedback(errors.balanceUrl)}
              data-field="balanceUrl"
            >
              <TextInput
                className={INPUT}
                type="url"
                inputMode="url"
                value={values.balanceUrl}
                onChange={(event) => set("balanceUrl", event.target.value)}
                placeholder="https://"
                autoComplete="off"
                autoCapitalize="off"
              />
            </FormField>
          </Card>
        </details>

        {problem !== undefined && (
          <Message intent="danger" role="alert">
            {problem}
          </Message>
        )}
        {/* Under the thumb however long the form is. */}
        <div className="-mx-4 sticky bottom-0 z-content-sticky bg-linear-to-t from-60% from-bg-subtle to-transparent px-4 pt-4 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <Button
            type="submit"
            variant="solid"
            intent={blockedReason === undefined ? "brand" : "neutral"}
            size="xl"
            className="w-full"
            loading={busy}
            disabled={busy || blockedReason !== undefined}
          >
            {submitLabel}
          </Button>
        </div>
      </div>
    </form>
  );
}

/** The card as it will look in the wallet, from what's typed so far. */
function Preview({ values, card }: { values: CardFormValues; card: CardWithBalance | undefined }) {
  const today = toDateOnly();
  const expiresOn = values.expiry === "date" && isDateOnly(values.expiresOn) ? values.expiresOn : null;
  const balanceCents = card?.balanceCents ?? parseDollars(values.balance) ?? 0;
  // Nothing typed yet isn't used up, and an archived card isn't what this form is about.
  const status = cardStatus({ balanceCents: balanceCents || 1, expiresOn, archivedAt: null, today });
  return (
    <div aria-hidden="true" className="lg:sticky lg:top-24">
      <CardPreview
        merchant={values.merchant.trim() || "New card"}
        label={values.label.trim() || undefined}
        balanceCents={balanceCents}
        currency={card?.currency}
        status={status}
        daysToExpiry={daysToExpiry(expiresOn, today)}
      />
    </div>
  );
}

function BarcodePreview({ format, number }: { format: BarcodeKind; number: string }): ReactNode {
  if (format === "none") return <p className="text-fg-subtle text-sm">The card's page shows the number without a barcode.</p>;
  return (
    <>
      <Barcode format={format} value={number} className="overflow-hidden rounded-lg border border-border-subtle" />
      <p className="text-fg-subtle text-sm">Hold it against the card. If the bars don't match, try another kind.</p>
    </>
  );
}

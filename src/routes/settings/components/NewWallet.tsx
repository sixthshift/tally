import { Button } from "@sixthshift/design-system/button";
import { toast } from "@sixthshift/design-system/overlay";
import { TextInput } from "@sixthshift/design-system/text-input";
import { useId, useState } from "react";
import type { WriteAccess } from "../../../client/access";
import { useAction, walletActions } from "../../../client/settings";
import { ActionRow } from "../../../components/shell/Section";
import { PlusIcon } from "../../../components/ui/icons";
import { WRAP_LG } from "../../../components/ui/narrow";

/** The end of the list of wallets: a row that opens into a name to type. */
export function NewWallet({ access }: { access: WriteAccess }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const { busy, error, run, clearError } = useAction();
  const id = useId();
  const close = () => {
    setOpen(false);
    setName("");
    clearError();
  };
  if (!open) {
    return (
      <ActionRow
        icon={<PlusIcon size={22} />}
        label="New wallet"
        description={access.changeReason}
        disabled={!access.canChange}
        onClick={() => setOpen(true)}
      />
    );
  }
  return (
    <form
      className="flex flex-col gap-2 px-4 py-3"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!(await run(() => walletActions.create(name)))) return;
        toast({ title: `${name.trim()} made` });
        close();
      }}
    >
      <label htmlFor={id} className="font-medium text-sm">
        New wallet
      </label>
      <TextInput
        id={id}
        className="h-11 text-base"
        value={name}
        onChange={(event) => setName(event.target.value)}
        onKeyDown={(event) => event.key === "Escape" && close()}
        placeholder="Such as Work"
        maxLength={80}
        autoFocus
      />
      {error !== undefined && (
        <p role="alert" className="text-fg-danger text-sm">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          type="submit"
          variant="solid"
          intent="brand"
          size="lg"
          className={WRAP_LG}
          disabled={!access.canChange || busy || name.trim() === ""}
          loading={busy}
        >
          Create
        </Button>
        <Button type="button" variant="ghost" intent="neutral" size="lg" className={WRAP_LG} onClick={close} disabled={busy}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

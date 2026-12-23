import { Button } from "@sixthshift/design-system/button";
import { TextInput } from "@sixthshift/design-system/text-input";
import { type ReactNode, useId, useState } from "react";
import { problemText } from "../../../client/problem";
import { WRAP_LG } from "../../../components/ui/narrow";

/**
 * A name that can be changed where it stands: a person's, a passkey's, a
 * wallet's. Rename swaps the text for a field with Save and Cancel; Enter
 * saves and Escape cancels.
 */
export function InlineName({
  label,
  value,
  heading = false,
  icon,
  onSave,
  disabled,
  description,
  actions,
}: {
  /** Names the field and the Rename button for assistive tech: "Your name", "Passkey name". */
  label: string;
  value: string;
  /** Show the name as an `h2`, heading the page. */
  heading?: boolean;
  /** Drawn before the name, such as an `Avatar`. */
  icon?: ReactNode;
  /** Leave out for someone who may see the name but not change it. */
  onSave?: (next: string) => Promise<void>;
  disabled?: boolean;
  description?: ReactNode;
  /** More buttons beside Rename, such as a passkey's Remove. */
  actions?: ReactNode;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | undefined>();
  const id = useId();

  if (!editing || onSave === undefined) {
    return (
      <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3">
        {icon}
        <div className="flex min-w-0 flex-1 basis-24 flex-col gap-0.5">
          {heading ? <h2 className="break-words font-bold text-xl tracking-tight">{value}</h2> : <span className="break-words font-medium">{value}</span>}
          {description !== undefined && <span className="text-fg-subtle text-sm">{description}</span>}
        </div>
        {onSave !== undefined && (
          <Button
            type="button"
            variant="soft"
            intent="neutral"
            size="lg"
            className={WRAP_LG}
            disabled={disabled}
            aria-label={`Rename ${label.toLowerCase()}: ${value}`}
            onClick={() => {
              setDraft(value);
              setProblem(undefined);
              setEditing(true);
            }}
          >
            Rename
          </Button>
        )}
        {actions}
      </div>
    );
  }

  return (
    <form
      className="flex flex-col gap-2 px-4 py-3"
      onSubmit={async (event) => {
        event.preventDefault();
        setBusy(true);
        setProblem(undefined);
        try {
          await onSave(draft.trim());
          setEditing(false);
        } catch (error) {
          setProblem(problemText(error));
        } finally {
          setBusy(false);
        }
      }}
    >
      <label htmlFor={id} className="font-medium text-sm">
        {label}
      </label>
      <TextInput
        id={id}
        className="h-11 text-base"
        value={draft}
        maxLength={80}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => event.key === "Escape" && setEditing(false)}
        autoFocus
        aria-invalid={problem !== undefined || undefined}
        aria-describedby={problem === undefined ? undefined : `${id}-problem`}
      />
      {problem !== undefined && (
        <p id={`${id}-problem`} role="alert" className="text-fg-danger text-sm">
          {problem}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="solid" intent="brand" size="lg" className={WRAP_LG} loading={busy} disabled={busy}>
          Save
        </Button>
        <Button type="button" variant="ghost" intent="neutral" size="lg" className={WRAP_LG} onClick={() => setEditing(false)} disabled={busy}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

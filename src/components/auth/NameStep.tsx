import { Button } from "@sixthshift/design-system/button";
import { FormField } from "@sixthshift/design-system/form-field";
import { Message } from "@sixthshift/design-system/message";
import { TextInput } from "@sixthshift/design-system/text-input";

export type NameStepProps = {
  name: string;
  setName: (name: string) => void;
  onSubmit: () => void;
  busy: boolean;
  /** Something else on the page is under way. */
  disabled?: boolean;
  error?: string;
  /** Under the button: what the passkey is, in a sentence. */
  hint?: string;
};

/** A name, then a passkey on this device: the setup and invite pages' one step. */
export function NameStep({ name, setName, onSubmit, busy, disabled = false, error, hint }: NameStepProps) {
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <FormField label="Your name" description="What the people you share cards with will see.">
        <TextInput className="h-12 text-base" value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" maxLength={80} required />
      </FormField>
      {error !== undefined && (
        <Message intent="danger" role="alert">
          {error}
        </Message>
      )}
      <Button type="submit" variant="solid" intent="brand" size="xl" className="w-full" loading={busy} disabled={busy || disabled}>
        Create passkey
      </Button>
      {hint !== undefined && <p className="text-center text-fg-subtle text-sm">{hint}</p>}
    </form>
  );
}

export const PASSKEY_HINT = "A passkey signs you in with this device's face, fingerprint or screen lock. There's no password.";

import { Button } from "@sixthshift/design-system/button";
import { toast } from "@sixthshift/design-system/overlay";
import { useSignOut } from "../../client/authFlows";
import { TOAST_FULL_WIDTH_CLASS } from "../shell/AppShell";
import { ConfirmModal } from "../ui/ConfirmModal";

/**
 * Every Sign out button in the app. Signing out deletes what this person
 * hasn't sent (docs/spec.md §3.8), so with anything waiting it asks first.
 * A problem goes in a toast, because signing out may take the page away.
 */
export function SignOutButton({ variant = "outline", className }: { variant?: "outline" | "ghost"; className?: string }) {
  const { busy, unsent, ask, cancel, confirm } = useSignOut((message) =>
    toast({ intent: "danger", className: TOAST_FULL_WIDTH_CLASS, title: "Sign-out didn't finish", children: message, duration: 0 })
  );
  const it = unsent === 1 ? "it" : "them";
  return (
    <>
      <Button type="button" variant={variant} intent="neutral" size="xl" className={className} onClick={() => void ask()} loading={busy} disabled={busy}>
        Sign out
      </Button>
      {unsent > 0 && (
        <ConfirmModal title="Sign out and lose unsent changes?" confirm="Sign out anyway" onClose={cancel} onConfirm={confirm}>
          <p>
            {unsent === 1 ? "1 change on this device hasn't" : `${unsent} changes on this device haven't`} reached Tally yet. Signing out deletes {it}. Wait for
            a connection to send {it} first.
          </p>
        </ConfirmModal>
      )}
    </>
  );
}

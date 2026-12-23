import { Button } from "@sixthshift/design-system/button";
import { Message } from "@sixthshift/design-system/message";
import { Modal } from "@sixthshift/design-system/modal";
import { type ReactNode, useEffect, useState } from "react";
import { problemText } from "../../client/problem";
import { holdToasts } from "./layers";
import { WRAP_XL } from "./narrow";

export type ConfirmModalProps = {
  title: string;
  children: ReactNode;
  /** The confirming button's words, naming what happens: "Remove Bob". */
  confirm: string;
  /** Danger for something that can't be taken back. */
  intent?: "danger" | "brand";
  /** What to say if it turns out to have gone, for `problemText`. */
  gone?: string;
  /** Resolves when done; the words for a thrown error are shown and the modal stays. */
  onConfirm: () => Promise<void>;
  onClose: () => void;
};

/** "Are you sure?", for the few things that can't be undone with a tap. Red is the confirm's alone. */
export function ConfirmModal({ title, children, confirm, intent = "danger", gone, onConfirm, onClose }: ConfirmModalProps) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | undefined>();
  // On a phone a toast sits over the question's words (./useWaitingToasts.ts).
  useEffect(holdToasts, []);
  return (
    <Modal size="md" className="@container" onOpenChange={(open) => !open && onClose()} closable>
      <Modal.Header>
        <h2 className="font-semibold text-lg">{title}</h2>
      </Modal.Header>
      <Modal.Body className="flex flex-col gap-3">
        {children}
        {problem !== undefined && (
          <Message intent="danger" role="alert">
            {problem}
          </Message>
        )}
      </Modal.Body>
      <Modal.Footer className="flex-col-reverse gap-2 pb-[max(1rem,env(safe-area-inset-bottom))] sm:flex-row sm:justify-end [&_.btn]:w-full sm:[&_.btn]:w-auto">
        <Button type="button" variant="ghost" intent="neutral" size="xl" className={`${WRAP_XL} sm:shrink-0`} onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button
          type="button"
          variant="solid"
          intent={intent}
          size="xl"
          className={WRAP_XL}
          loading={busy}
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setProblem(undefined);
            try {
              await onConfirm();
              onClose();
            } catch (error) {
              setProblem(problemText(error, gone));
            } finally {
              setBusy(false);
            }
          }}
        >
          {confirm}
        </Button>
      </Modal.Footer>
    </Modal>
  );
}

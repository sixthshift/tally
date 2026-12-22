import { Button } from "@sixthshift/design-system/button";
import { toast } from "@sixthshift/design-system/overlay";
import { TextInput } from "@sixthshift/design-system/text-input";
import { useId } from "react";
import { copyText } from "../../../client/cards";
import { canShare, shareLink } from "../../../client/settings";
import { CopyIcon, ShareIcon } from "../../../components/ui/icons";
import { WRAP_LG } from "../../../components/ui/narrow";
import { formatDate } from "../../../lib/dates";

/** "26 Oct 2026, 1:30 pm": when a link stops working. */
export function formatUntil(iso: string): string {
  const time = new Date(iso).toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit" });
  return `${formatDate(iso)}, ${time}`;
}

/**
 * A freshly made single-use link: the URL to select, Copy, and Share where the
 * phone has a share sheet. Shown once; the server keeps only its hash.
 */
export function LinkBox({ label, url, expiresAt, shareTitle }: { label: string; url: string; expiresAt: string; shareTitle: string }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border-brand-subtle bg-bg-brand-subtle/40 p-3">
      <label htmlFor={id} className="font-medium text-sm">
        {label}
      </label>
      <TextInput id={id} readOnly value={url} className="h-11 font-mono text-sm" onFocus={(event) => event.target.select()} />
      <p className="text-fg-subtle text-sm">Works once, until {formatUntil(expiresAt)}. Send it however you like.</p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          intent="neutral"
          size="lg"
          className={`${WRAP_LG} gap-1.5`}
          onClick={async () =>
            toast(
              (await copyText(url)) ? { title: "Link copied" } : { intent: "danger", title: "Couldn't copy", children: "Select the link and copy it by hand." }
            )
          }
        >
          <CopyIcon size={18} />
          Copy link
        </Button>
        {canShare() && (
          <Button type="button" variant="outline" intent="neutral" size="lg" className={`${WRAP_LG} gap-1.5`} onClick={() => void shareLink(url, shareTitle)}>
            <ShareIcon size={18} />
            Share
          </Button>
        )}
      </div>
    </div>
  );
}

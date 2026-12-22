import { Button } from "@sixthshift/design-system/button";
import { useEffect, useId, useMemo } from "react";
import { photoUrl } from "../../../client/cards";
import { CameraIcon } from "../../../components/ui/icons";
import { PHOTO_SIDES, type PhotoSide } from "../../../domain/card";

/** What the form will do to the photos on Save: files to upload by side, and saved photos to delete. */
export type PhotoChanges = { add: Partial<Record<PhotoSide, File>>; remove: string[] };

const SIDE_NAMES: Record<PhotoSide, string> = { front: "Front", back: "Back" };

/** A preview URL for a picked file, revoked when it changes or the field goes. */
function usePreview(file: File | undefined): string | undefined {
  const url = useMemo(() => (file === undefined ? undefined : URL.createObjectURL(file)), [file]);
  useEffect(() => () => (url === undefined ? undefined : URL.revokeObjectURL(url)), [url]);
  return url;
}

function Slot({
  side,
  saved,
  changes,
  onChange,
  online,
}: {
  side: PhotoSide;
  saved: { id: string } | undefined;
  changes: PhotoChanges;
  onChange: (next: PhotoChanges) => void;
  online: boolean;
}) {
  const inputId = useId();
  const picked = changes.add[side];
  const preview = usePreview(picked);
  const keptSaved = saved !== undefined && !changes.remove.includes(saved.id) ? saved : undefined;
  const src = preview ?? (keptSaved !== undefined && online ? photoUrl(keptSaved.id) : undefined);
  const name = SIDE_NAMES[side];

  const pick = (file: File | undefined) => {
    if (file === undefined) return;
    onChange({ ...changes, add: { ...changes.add, [side]: file } });
  };
  const clear = () => {
    const add = { ...changes.add };
    delete add[side];
    onChange({ add, remove: saved !== undefined && !changes.remove.includes(saved.id) ? [...changes.remove, saved.id] : changes.remove });
  };
  const has = picked !== undefined || keptSaved !== undefined;

  return (
    <div className="flex flex-col gap-2">
      <span className="font-medium text-sm">{name}</span>
      <div className="flex aspect-[1.586] w-full items-center justify-center overflow-hidden rounded-lg border border-border-normal border-dashed bg-bg-subtle">
        {src !== undefined ? (
          <img src={src} alt={`${name} of the card`} className="size-full object-cover" />
        ) : has ? (
          <span className="px-2 text-center text-fg-subtle text-xs">Saved. Shown when online.</span>
        ) : (
          <span className="text-fg-subtle">
            <CameraIcon size={24} />
          </span>
        )}
      </div>
      <div className="flex gap-1">
        <label
          htmlFor={inputId}
          className="flex min-h-11 flex-1 cursor-pointer items-center justify-center rounded-md border border-border-normal px-2 font-medium text-sm hover:bg-bg-subtle-hovered has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-focus-ring"
        >
          {has ? "Replace" : "Add photo"}
          <input
            id={inputId}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/heic"
            className="sr-only"
            aria-label={`${has ? "Replace" : "Add"} ${name.toLowerCase()} photo`}
            onChange={(event) => {
              pick(event.target.files?.[0]);
              event.target.value = "";
            }}
          />
        </label>
        {has && (
          <Button
            type="button"
            variant="ghost"
            intent="neutral"
            size="lg"
            className="h-11 px-3"
            onClick={clear}
            aria-label={`Remove ${name.toLowerCase()} photo`}
          >
            Remove
          </Button>
        )}
      </div>
    </div>
  );
}

/** The front and back photos: pick, preview, replace or remove. Nothing is sent until the form is saved. */
export function PhotoFields({
  existing,
  changes,
  onChange,
  online,
}: {
  existing: readonly { id: string; side: PhotoSide }[];
  changes: PhotoChanges;
  onChange: (next: PhotoChanges) => void;
  online: boolean;
}) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 font-medium text-sm">Photos</legend>
      <p className="-mt-1 mb-1 text-fg-subtle text-sm">Up to 8 MB each. For a paper voucher with no number, the photo is the card.</p>
      <div className="grid grid-cols-2 gap-3">
        {PHOTO_SIDES.map((side) => (
          <Slot key={side} side={side} saved={existing.find((photo) => photo.side === side)} changes={changes} onChange={onChange} online={online} />
        ))}
      </div>
    </fieldset>
  );
}

// Card photos (docs/spec.md §3.2, §7.4, §8): one front and one back per card,
// stored as encrypted files at DATA_DIR/photos/<id>. The API routes in
// src/routes/api/photos.ts call these handlers with the request they hold.
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import photos from "../../db/models/photo/repo";
import type { PhotoContentType } from "../../db/models/photo/schema";
import { type CardView, PHOTO_SIDES, type PhotoSide } from "../../domain/card";
import { sessionUser } from "../auth/session";
import { dataDir } from "../core/boot";
import { HttpError, NotFoundError } from "../core/errors";
import { decryptBytes, encryptBytes } from "../crypto";
import { requireCard } from "./access";
import { cardView } from "./view";

export const MAX_PHOTO_BYTES = 8 * 1024 * 1024;

/** Room for the multipart envelope around one file at the limit. */
const MAX_BODY_BYTES = MAX_PHOTO_BYTES + 64 * 1024;

function photosDir(): string {
  const dir = join(dataDir(), "photos");
  mkdirSync(dir, { recursive: true });
  return dir;
}

function photoPath(id: string): string {
  return join(photosDir(), id);
}

const ascii = (bytes: Uint8Array, from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
const HEIC_BRANDS = new Set(["heic", "heix", "heim", "heis", "hevc", "hevx", "mif1", "msf1"]);

/**
 * The image type the bytes themselves say, or null when they are none of the
 * four Tally keeps. The browser's declared type is ignored: what is served
 * back as `image/png` must be a PNG. Pure.
 */
export function sniffImageType(bytes: Uint8Array): PhotoContentType | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((b, i) => bytes[i] === b)) return "image/png";
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 12) === "WEBP") return "image/webp";
  if (bytes.length >= 12 && ascii(bytes, 4, 8) === "ftyp" && HEIC_BRANDS.has(ascii(bytes, 8, 12))) return "image/heic";
  return null;
}

/** A refusal as the JSON response the routes send. Messages carry no secret. */
function refusal(error: unknown): Response {
  if (error instanceof HttpError) return Response.json({ message: error.message }, { status: error.status });
  throw error;
}

async function signedIn(request: Request) {
  const me = await sessionUser(request.headers);
  if (!me) throw new HttpError(401, "Sign in to continue");
  return me;
}

const TOO_BIG = "Photos can be up to 8 MB.";

/**
 * The request body, read to its end but never past `max` bytes: 413 as soon
 * as it passes. Counted as it streams in, so a missing or false
 * Content-Length can't slip a bigger body past the check above it.
 */
async function readBody(request: Request, max: number): Promise<Uint8Array<ArrayBuffer>> {
  const declared = request.headers.get("content-length");
  if (declared !== null && Number(declared) > max) throw new HttpError(413, TOO_BIG);
  if (request.body === null) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let total = 0;
  const reader = request.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => {});
      throw new HttpError(413, TOO_BIG);
    }
    chunks.push(value);
  }
  const body = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    body.set(chunk, at);
    at += chunk.byteLength;
  }
  return body;
}

/**
 * POST /api/cards/:id/photos — multipart with `side` (front or back) and
 * `file`, one JPEG, PNG, WebP or HEIC image of at most 8 MB. A photo of a
 * side the card already has replaces it. Answers 201 with the card's view.
 */
export async function handlePhotoUpload(request: Request, cardId: string): Promise<Response> {
  try {
    const me = await signedIn(request);
    requireCard(me.id, cardId);
    const body = await readBody(request, MAX_BODY_BYTES);
    let form: FormData;
    try {
      form = await new Response(body, { headers: { "content-type": request.headers.get("content-type") ?? "" } }).formData();
    } catch {
      throw new HttpError(400, "Send the photo as a multipart form.");
    }
    const side = form.get("side");
    const file = form.get("file");
    if (typeof side !== "string" || !(PHOTO_SIDES as readonly string[]).includes(side)) throw new HttpError(400, "Say which side: front or back.");
    if (!(file instanceof Blob)) throw new HttpError(400, "Attach one image as `file`.");
    if (file.size > MAX_PHOTO_BYTES) throw new HttpError(413, TOO_BIG);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const contentType = sniffImageType(bytes);
    if (!contentType) throw new HttpError(415, "Use a JPEG, PNG, WebP or HEIC image.");

    // The card is checked again after the awaits: it may have moved or gone meanwhile.
    requireCard(me.id, cardId);
    const id = crypto.randomUUID();
    const path = photoPath(id);
    writeFileSync(`${path}.tmp`, await encryptBytes(bytes));
    renameSync(`${path}.tmp`, path);
    let replaced: string | null;
    try {
      replaced = photos.replace({ id, cardId, side: side as PhotoSide, contentType });
    } catch (error) {
      rmSync(path, { force: true });
      throw error;
    }
    if (replaced) rmSync(photoPath(replaced), { force: true });
    const view: CardView = await cardView(requireCard(me.id, cardId));
    return Response.json(view, { status: 201 });
  } catch (error) {
    return refusal(error);
  }
}

/** The photo and its card, if the user may see that card; else NotFoundError. */
function requirePhoto(userId: string, photoId: string) {
  const photo = photos.get(photoId);
  if (!photo) throw new NotFoundError();
  requireCard(userId, photo.cardId);
  return photo;
}

/** GET /api/photos/:id — the decrypted image, never cached. */
export async function handlePhotoGet(request: Request, photoId: string): Promise<Response> {
  try {
    const me = await signedIn(request);
    const photo = requirePhoto(me.id, photoId);
    const bytes = await decryptBytes(new Uint8Array(readFileSync(photoPath(photo.id))));
    return new Response(bytes, {
      status: 200,
      headers: { "Content-Type": photo.contentType, "Content-Length": String(bytes.length), "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    return refusal(error);
  }
}

/** DELETE /api/photos/:id — removes the row and the file. */
export async function handlePhotoDelete(request: Request, photoId: string): Promise<Response> {
  try {
    const me = await signedIn(request);
    const photo = requirePhoto(me.id, photoId);
    photos.delete(photo.id);
    rmSync(photoPath(photo.id), { force: true });
    return Response.json({ ok: true });
  } catch (error) {
    return refusal(error);
  }
}

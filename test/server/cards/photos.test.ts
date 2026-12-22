// Card photos (docs/spec.md §3.2, §8): one front and one back, at most 8 MB,
// JPEG/PNG/WebP/HEIC by their bytes, served decrypted and never cached.
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import type { CardView } from "../../../src/domain/card";
import { handlePhotoDelete, handlePhotoGet, handlePhotoUpload, MAX_PHOTO_BYTES, sniffImageType } from "../../../src/server/cards/photos";
import { getSnapshot } from "../../../src/server/fns/snapshot";
import { person } from "../../helpers/people";
import { asUser, useTempDataDir } from "../../helpers/server";
import { addCard, household, jpeg, photoRequest, uploadRequest } from "./fixtures";

const data = useTempDataDir();

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const WEBP = new Uint8Array([...new TextEncoder().encode("RIFF"), 0, 0, 0, 0, ...new TextEncoder().encode("WEBPVP8 ")]);
const HEIC = new Uint8Array([0, 0, 0, 24, ...new TextEncoder().encode("ftypheic"), 0, 0, 0, 0]);

async function upload(cookie: string, cardId: string, side: string, bytes: Uint8Array, type?: string) {
  return handlePhotoUpload(uploadRequest(cookie, cardId, side, bytes, type), cardId);
}

const photoFiles = () => readdirSync(join(data.dir, "photos"));

test("upload, read back with the right type and no caching, then delete", async () => {
  const { ann, bob } = await household();
  const card = await addCard(ann);
  const response = await upload(bob.cookie, card.id, "back", PNG, "application/octet-stream");
  expect(response.status).toBe(201);
  const view = (await response.json()) as CardView;
  expect(view.photos).toEqual([{ id: expect.any(String), side: "back" }]);
  const photoId = view.photos[0]!.id;

  const got = await handlePhotoGet(photoRequest(ann.cookie, photoId), photoId);
  expect(got.status).toBe(200);
  expect(got.headers.get("Content-Type")).toBe("image/png");
  expect(got.headers.get("Cache-Control")).toBe("private, no-store");
  expect(new Uint8Array(await got.arrayBuffer())).toEqual(PNG);
  expect((await asUser(ann.cookie)(getSnapshot)).cards[0]!.photos).toEqual([{ id: photoId, side: "back" }]);

  const deleted = await handlePhotoDelete(photoRequest(ann.cookie, photoId, "DELETE"), photoId);
  expect(await deleted.json()).toEqual({ ok: true });
  expect(photoFiles()).toEqual([]);
  expect((await handlePhotoGet(photoRequest(ann.cookie, photoId), photoId)).status).toBe(404);
  expect((await asUser(ann.cookie)(getSnapshot)).cards[0]!.photos).toEqual([]);
});

test("one front and one back: a new photo of a side replaces the old, file and all", async () => {
  const ann = await person("Ann");
  const card = await addCard(ann);
  const first = (await (await upload(ann.cookie, card.id, "front", jpeg("one"))).json()) as CardView;
  await upload(ann.cookie, card.id, "back", jpeg("two"));
  const replaced = (await (await upload(ann.cookie, card.id, "front", jpeg("three"))).json()) as CardView;
  expect(replaced.photos.map((p) => p.side).sort()).toEqual(["back", "front"]);
  const oldFront = first.photos[0]!.id;
  expect(replaced.photos.some((p) => p.id === oldFront)).toBe(false);
  expect(existsSync(join(data.dir, "photos", oldFront))).toBe(false);
  expect(photoFiles().sort()).toEqual(replaced.photos.map((p) => p.id).sort());
});

test("JPEG, PNG, WebP and HEIC are told by their bytes; anything else is 415", async () => {
  expect(sniffImageType(jpeg())).toBe("image/jpeg");
  expect(sniffImageType(PNG)).toBe("image/png");
  expect(sniffImageType(WEBP)).toBe("image/webp");
  expect(sniffImageType(HEIC)).toBe("image/heic");
  expect(sniffImageType(new TextEncoder().encode("<html><script>alert(1)</script>"))).toBeNull();
  expect(sniffImageType(new TextEncoder().encode("GIF89a........"))).toBeNull();

  const ann = await person("Ann");
  const card = await addCard(ann);
  const html = new TextEncoder().encode("<html><script>alert(1)</script></html>");
  const refused = await upload(ann.cookie, card.id, "front", html, "image/jpeg");
  expect(refused.status).toBe(415);
  expect((await upload(ann.cookie, card.id, "front", HEIC, "image/heic")).status).toBe(201);
});

test("over 8 MB is 413; a bad side or no file is 400; nothing is stored", async () => {
  const ann = await person("Ann");
  const card = await addCard(ann);
  const big = new Uint8Array(MAX_PHOTO_BYTES + 1);
  big.set(jpeg());
  expect((await upload(ann.cookie, card.id, "front", big)).status).toBe(413);
  expect((await upload(ann.cookie, card.id, "inside", jpeg())).status).toBe(400);
  const noFile = new FormData();
  noFile.set("side", "front");
  const request = new Request(`http://localhost:9977/api/cards/${card.id}/photos`, { method: "POST", headers: { cookie: ann.cookie }, body: noFile });
  expect((await handlePhotoUpload(request, card.id)).status).toBe(400);
  expect(existsSync(join(data.dir, "photos")) ? photoFiles() : []).toEqual([]);
  // Exactly 8 MB is allowed.
  const max = new Uint8Array(MAX_PHOTO_BYTES);
  max.set(jpeg());
  expect((await upload(ann.cookie, card.id, "front", max)).status).toBe(201);
});

test("a body with no Content-Length is counted as it streams: past the cap is 413, and nothing is stored", async () => {
  const ann = await person("Ann");
  const card = await addCard(ann);
  // A small photo, and 20 MB of padding in another field: only the whole body's size can catch it.
  const form = new FormData();
  form.set("side", "front");
  form.set("file", new Blob([jpeg() as Uint8Array<ArrayBuffer>], { type: "image/jpeg" }), "small.jpg");
  form.set("padding", "x".repeat(20 * 1024 * 1024));
  const encoded = new Response(form);
  const bytes = new Uint8Array(await encoded.arrayBuffer());
  // Chunked, as a client that sends no Content-Length would.
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (let at = 0; at < bytes.length; at += 64 * 1024) controller.enqueue(bytes.subarray(at, at + 64 * 1024));
      controller.close();
    },
  });
  const request = new Request(`http://localhost:9977/api/cards/${card.id}/photos`, {
    method: "POST",
    headers: { cookie: ann.cookie, "content-type": encoded.headers.get("content-type")! },
    body: stream,
    duplex: "half",
  } as RequestInit);
  expect(request.headers.get("content-length")).toBeNull();
  expect((await handlePhotoUpload(request, card.id)).status).toBe(413);
  expect(existsSync(join(data.dir, "photos")) ? photoFiles() : []).toEqual([]);
});

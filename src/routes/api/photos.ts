import { createRoute } from "@tanstack/react-router";
import { handlePhotoDelete, handlePhotoGet, handlePhotoUpload } from "../../server/cards/photos";
import { Route as rootRoute } from "../root";

/** POST /api/cards/:id/photos — add or replace a card's front or back photo (multipart). */
export const cardPhotosRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/api/cards/$id/photos",
  server: {
    handlers: {
      POST: ({ request, params }) => handlePhotoUpload(request, params.id),
    },
  },
});

/** GET and DELETE /api/photos/:id — one photo, decrypted, or gone. */
export const photoRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/api/photos/$id",
  server: {
    handlers: {
      GET: ({ request, params }) => handlePhotoGet(request, params.id),
      DELETE: ({ request, params }) => handlePhotoDelete(request, params.id),
    },
  },
});

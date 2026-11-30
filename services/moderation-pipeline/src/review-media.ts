/**
 * The console's review-media proxy (ADR 0021 amendment 2026-11-28).
 *
 * Reviewers never get a storage path or a signed URL: the path starts with the
 * uploader's id, and a signed URL is a bearer link of whatever lifetime the
 * caller asks for. `console.review_media_ticket` gives the holder of an active
 * claim a 60-second ticket; this endpoint redeems it with the service role
 * (`moderation.redeem_review_media_ticket`, which re-checks the claim) and
 * streams the bytes. Same Request → Response shape as the worker (ADR 0009).
 *
 * Every failure is the same bare 404, so the endpoint cannot be used to tell
 * an unknown ticket from an expired one or a missing object, and no header
 * carries the path.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { MEDIA_BUCKET } from "@safeplace/api-client";

export const REVIEW_MEDIA_PATH = "/review/media";

export interface ReviewMediaSource {
  /** The media behind a live ticket, or null (unknown, expired, claim gone). */
  redeem(ticket: string): Promise<{ storagePath: string; contentType: string | null } | null>;
  download(storagePath: string): Promise<Blob>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// The content type was recorded at upload, so the uploader chose it: only
// raster image and video types pass, never HTML or SVG (script on this origin).
const SAFE_TYPE = /^(image\/(jpeg|png|gif|webp|heic|heif|avif)|video\/(mp4|quicktime|webm))$/i;

export function createReviewMediaHandler(options: {
  source: ReviewMediaSource | null;
  /** The console's origin; the only one granted CORS. */
  consoleOrigin: string | undefined;
}): (request: Request) => Promise<Response> {
  return async (request: Request): Promise<Response> => {
    const origin = request.headers.get("origin");
    const cors: Record<string, string> =
      options.consoleOrigin && origin === options.consoleOrigin
        ? { "access-control-allow-origin": origin, vary: "Origin" }
        : { vary: "Origin" };
    const notFound = (): Response =>
      new Response(null, { status: 404, headers: { "cache-control": "no-store", ...cors } });

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: { "access-control-allow-methods": "GET", ...cors } });
    }
    const ticket = new URL(request.url).searchParams.get("ticket");
    if (request.method !== "GET" || !options.source || !ticket || !UUID.test(ticket)) return notFound();

    try {
      const media = await options.source.redeem(ticket);
      if (!media) return notFound();
      const body = await options.source.download(media.storagePath);
      return new Response(body, {
        status: 200,
        headers: {
          "content-type": media.contentType && SAFE_TYPE.test(media.contentType) ? media.contentType : "application/octet-stream",
          "cache-control": "no-store, private",
          "content-disposition": "inline",
          "x-content-type-options": "nosniff",
          "content-security-policy": "default-src 'none'; sandbox",
          "referrer-policy": "no-referrer",
          ...cors,
        },
      });
    } catch {
      // The error can name the path; nothing of it goes to the log or the response.
      console.error("[moderation-pipeline] review media fetch failed");
      return notFound();
    }
  };
}

export function createSupabaseReviewMediaSource(supabase: SupabaseClient): ReviewMediaSource {
  return {
    async redeem(ticket) {
      const { data, error } = await supabase
        .schema("moderation")
        .rpc("redeem_review_media_ticket", { p_ticket: ticket });
      if (error) throw new Error("redeem failed");
      const row = (data as { storage_path: string; content_type: string | null }[] | null)?.[0];
      return row ? { storagePath: row.storage_path, contentType: row.content_type } : null;
    },
    async download(storagePath) {
      const { data, error } = await supabase.storage.from(MEDIA_BUCKET).download(storagePath);
      if (error || !data) throw new Error("download failed");
      return data;
    },
  };
}

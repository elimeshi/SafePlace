import { describe, expect, it, vi } from "vitest";
import { createReviewMediaHandler, type ReviewMediaSource } from "../review-media";

const LIVE = "11111111-1111-4111-8111-111111111111";
const PATH = "a0a0a0a0-uploader-uuid/secret-object-key";
const CONSOLE = "https://console.example";

function fakeSource(contentType: string | null = "image/jpeg", failDownload = false): ReviewMediaSource {
  return {
    redeem: vi.fn(async (t: string) => (t === LIVE ? { storagePath: PATH, contentType } : null)),
    download: vi.fn(async () => {
      if (failDownload) throw new Error(`object ${PATH} not found`);
      return new Blob([new Uint8Array([1, 2, 3])]);
    }),
  };
}
const get = (ticket: string, origin?: string, method = "GET") =>
  new Request(`https://worker.example/review/media?ticket=${ticket}`, { method, headers: origin ? { origin } : {} });
const handler = (source: ReviewMediaSource | null) => createReviewMediaHandler({ source, consoleOrigin: CONSOLE });

describe("review media proxy", () => {
  it("streams a live ticket's bytes, uncached, with no path in any header", async () => {
    const res = await handler(fakeSource())(get(LIVE, CONSOLE));
    expect(res.status).toBe(200);
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
    expect(res.headers.get("cache-control")).toBe("no-store, private");
    expect(res.headers.get("content-disposition")).toBe("inline");
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect(res.headers.get("access-control-allow-origin")).toBe(CONSOLE);
    for (const [, v] of res.headers) expect(v).not.toMatch(/uploader|secret-object-key/);
  });

  it.each([
    ["an unknown or expired ticket", fakeSource(), get("22222222-2222-4222-8222-222222222222")],
    ["a malformed ticket", fakeSource(), get("../etc/passwd")],
    ["a failed download", fakeSource("image/jpeg", true), get(LIVE)],
    ["a POST", fakeSource(), get(LIVE, undefined, "POST")],
    ["no configured store", null, get(LIVE)],
  ])("answers a bare 404 to %s", async (_, source, request) => {
    const res = await handler(source)(request);
    expect(res.status).toBe(404);
    expect(await res.text()).toBe("");
    for (const [, v] of res.headers) expect(v).not.toMatch(/uploader|secret-object-key/);
  });

  it("never serves an uploader-chosen active type, and grants CORS to the console origin only", async () => {
    const res = await handler(fakeSource("image/svg+xml"))(get(LIVE, "https://evil.example"));
    expect(res.headers.get("content-type")).toBe("application/octet-stream");
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { NO_RESTRICTION, type AccountRestriction } from "@safeplace/api-client";
import { appealArea, contentRefLine, restrictionSurface, writeFailureSurface } from "../model";

const NOW = new Date("2026-11-15T12:00:00Z");
const SUSPENDED: AccountRestriction = { ...NO_RESTRICTION, state: "suspended", until: "2026-11-16T12:00:00Z", actionId: "a" };
const EXPIRED: AccountRestriction = { ...SUSPENDED, until: "2026-11-14T12:00:00Z" };
const BANNED: AccountRestriction = { ...NO_RESTRICTION, state: "banned", actionId: "a" };
const RLS = new Error('addComment: new row violates row-level security policy for table "comments"');

describe("restriction surfaces", () => {
  it.each([
    ["no restriction loaded", null, "none"],
    ["none", NO_RESTRICTION, "none"],
    ["suspended", SUSPENDED, "suspended"],
    ["suspension already over", EXPIRED, "none"],
    ["banned", BANNED, "banned"],
  ] as const)("%s → %s", (_n, r, surface) => {
    expect(restrictionSurface(r, NOW)).toBe(surface);
  });

  it.each([
    ["comment RLS denial while suspended", RLS, SUSPENDED, "comment", "sheet"],
    ["profile guard while suspended", new Error("account restricted: profile_edit"), SUSPENDED, "profile_edit", "sheet"],
    ["report RLS denial while suspended (reporting is allowed)", RLS, SUSPENDED, "report", "generic"],
    ["RLS denial while banned", RLS, BANNED, "interaction", "banned"],
    ["RLS denial, not restricted (e.g. not a member)", RLS, NO_RESTRICTION, "post", "generic"],
    ["RLS denial after the suspension ended", RLS, EXPIRED, "post", "generic"],
    ["network failure while suspended", new Error("Failed to fetch"), SUSPENDED, "post", "generic"],
  ] as const)("write failure: %s → %s", (_n, e, fresh, action, out) => {
    expect(writeFailureSurface(e, fresh, action, NOW)).toBe(out);
  });

  it.each([
    ["none, with an action", SUSPENDED, false, "form"],
    ["just sent", SUSPENDED, true, "received"],
    ["pending", { ...SUSPENDED, appealState: "pending" }, false, "received"],
    ["upheld (one appeal per action)", { ...BANNED, appealState: "upheld" }, false, "upheld"],
  ] as const)("appeal area: %s → %s", (_n, r, sent, out) => {
    expect(appealArea(r, sent)).toBe(out);
  });

  it("names the triggering content as the lab does, cut at a word", () => {
    const at = new Date(2026, 10, 14, 11).toISOString();
    expect(contentRefLine({ kind: "comment", createdAt: at, excerpt: "אתה לא מבין כלום בכלל!!", media: false })).toBe(
      'תגובה שכתבת ב-14.11: "אתה לא מבין כלום…"'
    );
    expect(contentRefLine({ kind: "post", createdAt: at, excerpt: null, media: true })).toBe("תמונה בפוסט מ-14.11");
  });
});

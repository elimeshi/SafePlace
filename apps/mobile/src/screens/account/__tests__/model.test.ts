import { describe, expect, it } from "vitest";
import type { UploaderMediaView } from "@safeplace/api-client";
import { avatarStatus, presetAt, presetIndexOf, profilePatch, shouldPollAvatar, validateProfileForm } from "../model";

const view = (state: UploaderMediaView["state"], id = "m1"): UploaderMediaView => ({ id, classification: "general", state, foundGroups: [] });

describe("profile form limits (database checks: name 2–30, bio ≤ 300, in code points)", () => {
  it.each([
    ["one letter", "א", "", false],
    ["two letters", "אב", "", true],
    ["padded to two by spaces", "  א  ", "", false],
    ["30 letters", "א".repeat(30), "", true],
    ["31 letters", "א".repeat(31), "", false],
    ["30 emoji (60 UTF-16 units)", "🙂".repeat(30), "", true],
    ["bio of 300", "אבי", "ב".repeat(300), true],
    ["bio of 301", "אבי", "ב".repeat(301), false],
    ["bio of 300 plus outer spaces", "אבי", ` ${"ב".repeat(300)} `, true],
  ])("%s", (_n, name, bio, ok) => {
    expect(validateProfileForm({ name, bio }).ok).toBe(ok);
  });
});

describe("profilePatch", () => {
  const saved = { displayName: "אבי מזרחי", bio: "ביו" };
  it.each([
    ["unchanged", { name: "אבי מזרחי", bio: "ביו" }, null],
    ["only outer spaces added", { name: " אבי מזרחי ", bio: "ביו " }, null],
    ["name changed, trimmed", { name: " אבי  ", bio: "ביו" }, { displayName: "אבי" }],
    ["bio cleared → null", { name: "אבי מזרחי", bio: "  " }, { bio: null }],
    ["both", { name: "דוד", bio: "חדש" }, { displayName: "דוד", bio: "חדש" }],
  ])("%s", (_n, form, out) => {
    expect(profilePatch(saved, form)).toEqual(out);
  });
  it("an empty saved bio and an empty field are no change", () => {
    expect(profilePatch({ displayName: "אבי", bio: null }, { name: "אבי", bio: "" })).toBeNull();
  });
});

describe("avatar status (owner)", () => {
  it.each([
    ["no photo", null, null, "none", false],
    ["processing", view("processing"), null, "processing", true],
    ["under review", view("under_review"), null, "review", false],
    ["a group found", view("filtered_for_some_viewers"), null, "notice", false],
    ["notice dismissed for this photo", view("filtered_for_some_viewers"), "m1", "none", false],
    ["dismissed an older photo", view("filtered_for_some_viewers", "m2"), "m1", "notice", false],
    ["published", view("published"), null, "none", false],
    ["removed by moderation", view("removed"), null, "none", false],
  ] as const)("%s → %s", (_n, v, dismissed, status, poll) => {
    expect(avatarStatus(v, dismissed)).toBe(status);
    expect(shouldPollAvatar(v)).toBe(poll);
  });
});

describe("preset ids", () => {
  it("round-trips p01…p12 with the ui's 0-based index and rejects anything else", () => {
    expect(presetIndexOf("p01")).toBe(0);
    expect(presetIndexOf("p12")).toBe(11);
    expect(presetAt(9)).toBe("p10");
    expect(presetAt(12)).toBeUndefined();
    expect(presetIndexOf(null)).toBeNull();
    expect(presetIndexOf("p13" as never)).toBeNull();
  });
});

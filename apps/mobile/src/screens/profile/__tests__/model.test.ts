import { describe, expect, it } from "vitest";
import type { FeedEntry } from "@/screens/feed/types";
import { applyFollow, avatarOf, firstName, memberSinceLabel, postMenuFor, type ProfileVM } from "../model";

describe("avatarOf: a withheld photo renders exactly like no photo (legal #17)", () => {
  it.each([
    ["served and signed", { avatarMediaId: "m1", avatarFiltered: false, avatarPreset: null }, "https://signed", { uri: "https://signed", preset: null }],
    ["filtered, even if a url leaked in", { avatarMediaId: "m1", avatarFiltered: true, avatarPreset: null }, "https://signed", { uri: null, preset: null }],
    ["served but not signable", { avatarMediaId: "m1", avatarFiltered: false, avatarPreset: null }, null, { uri: null, preset: null }],
    ["preset p04", { avatarMediaId: null, avatarFiltered: false, avatarPreset: "p04" as const }, null, { uri: null, preset: 3 }],
    ["nothing", { avatarMediaId: null, avatarFiltered: false, avatarPreset: null }, null, { uri: null, preset: null }],
  ])("%s", (_, row, url, expected) => {
    expect(avatarOf(row, url)).toEqual(expected);
  });
});

describe("applyFollow", () => {
  const base: ProfileVM = {
    id: "u1",
    name: "דוד לוינסון",
    bio: "",
    memberSince: "2026-10-15T12:00:00Z",
    avatar: { uri: null, preset: null },
    counts: { followers: 0, following: 3, groups: 1 },
    isSelf: false,
    following: false,
    canFollow: true,
  };
  it("follow counts up; unfollow counts down, never below zero, and offers follow again", () => {
    const followed = applyFollow(base, true);
    expect(followed).toMatchObject({ following: true, counts: { followers: 1 } });
    expect(applyFollow({ ...base, following: true, canFollow: false }, false)).toMatchObject({ following: false, canFollow: true, counts: { followers: 0 } });
    expect(applyFollow(base, false)).toBe(base);
  });
});

describe("labels", () => {
  it("member since: month and year; nothing for a bad date", () => {
    expect(memberSinceLabel("2026-10-15T12:00:00Z")).toBe("חבר מאז אוקטובר 2026");
    expect(memberSinceLabel("nope")).toBe("");
  });
  it("first name for the empty-profile line", () => {
    expect(firstName("  נתנאל אדלר ")).toBe("נתנאל");
  });
});

describe("postMenuFor: own posts never offer report / mute / block", () => {
  const e = (authorId: string, placement: "followed" | "suggested", saved: boolean) =>
    ({ item: { authorId, placement, stats: { viewerSaved: saved } } }) as unknown as FeedEntry;
  it.each([
    [e("me", "followed", true), { own: true, saved: true }],
    [e("u2", "followed", false), { own: false, saved: false, variant: "standard" }],
    [e("u2", "suggested", true), { own: false, saved: true, variant: "suggested" }],
  ])("%#", (entry, expected) => {
    expect(postMenuFor(entry, "me")).toEqual(expected);
  });
});

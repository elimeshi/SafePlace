import { describe, expect, it } from "vitest";
import { resolveDefaultFilterSettings } from "@safeplace/visibility-policy";
import { DANGEROUS_SETTINGS, IDLE, buildWarning, flowStep, patchOf, requiresDoubleConfirm, type FilterChange, type FlowEvent, type FlowState } from "../dangerous";

describe("which settings are dangerous (decision 4)", () => {
  it.each([
    ["sex", true],
    ["violence", true],
    ["religion", true],
    ["addictions", true],
    ["filterAppliesToAvatars", true],
    ["showSuggestedPosts", true],
    ["defaultPostExposure", false],
    ["whoCanFollow", false],
    ["discoverableInSearch", false],
    ["displayName", false],
  ])("%s → %s", (setting, dangerous) => {
    expect(requiresDoubleConfirm(setting)).toBe(dangerous);
  });

  it("covers exactly the six content-filter controls", () => {
    expect(DANGEROUS_SETTINGS).toHaveLength(6);
  });
});

describe("buildWarning", () => {
  // personal-lab.html WARN, verbatim (locked 2026-11-28).
  it.each<[string, FilterChange, { from: string; to: string; body: string }]>([
    [
      "loosen",
      { kind: "level", group: "sex", from: 0, to: 1 },
      { from: "נשים · מוסתר", to: "נשים · חלקי", body: 'אתה עומד לשנות את הסינון בתחום נשים מ"מוסתר" ל"חלקי". מעכשיו יוצגו לך תמונות של נשים בלבוש צנוע. השינוי ייכנס לתוקף מיד, ואפשר לשנות שוב בכל עת.' },
    ],
    [
      "tighten",
      { kind: "level", group: "violence", from: 1, to: 0 },
      { from: "אלימות · חלקי", to: "אלימות · מוסתר", body: 'אתה עומד לשנות את הסינון בתחום אלימות מ"חלקי" ל"מוסתר". מעכשיו לא יוצג לך תוכן אלים. השינוי ייכנס לתוקף מיד, ואפשר לשנות שוב בכל עת.' },
    ],
    [
      "avatars",
      { kind: "avatars", to: false },
      { from: "סינון תמונות פרופיל · מופעל", to: "כבוי", body: "אתה עומד לכבות את הסינון בתמונות פרופיל. מעכשיו יוצגו לך תמונות פרופיל של נשים; שאר התחומים ממשיכים לחול. השינוי ייכנס לתוקף מיד, ואפשר להפעיל שוב בכל עת." },
    ],
    [
      "suggest",
      { kind: "suggested", to: false },
      { from: "פוסטים מוצעים · מוצגים", to: "לא מוצגים", body: "אתה עומד להפסיק את הצגת הפוסטים המוצעים. מעכשיו יוצגו לך רק פוסטים מאנשים ומקבוצות שאתה עוקב אחריהם. השינוי ייכנס לתוקף מיד, ואפשר לשנות שוב בכל עת." },
    ],
  ])("reproduces the lab's %s variant", (_, change, expected) => {
    expect(buildWarning(change)).toEqual(expected);
  });

  it("warns in both directions for every control, naming the target level", () => {
    for (const group of ["sex", "violence", "religion", "addictions"] as const) {
      for (const [from, to] of [[0, 2], [2, 0], [1, 2], [2, 1]]) {
        const w = buildWarning({ kind: "level", group, from: from!, to: to! });
        expect(w.body).toMatch(/^אתה עומד לשנות את הסינון בתחום .+ השינוי ייכנס לתוקף מיד, ואפשר לשנות שוב בכל עת\.$/);
        expect(w.from).not.toBe(w.to);
      }
    }
    expect(buildWarning({ kind: "avatars", to: true }).to).not.toBe(buildWarning({ kind: "avatars", to: false }).to);
    expect(buildWarning({ kind: "suggested", to: true }).to).not.toBe(buildWarning({ kind: "suggested", to: false }).to);
  });
});

describe("the double-confirm step machine", () => {
  const change: FilterChange = { kind: "level", group: "sex", from: 0, to: 1 };
  const run = (events: FlowEvent[]) =>
    events.reduce<{ state: FlowState; writes: FilterChange[] }>(
      (acc, e) => {
        const r = flowStep(acc.state, e);
        return { state: r.state, writes: r.write ? [...acc.writes, r.write] : acc.writes };
      },
      { state: IDLE, writes: [] }
    );
  const open: FlowEvent = { type: "open", change };

  it.each<[string, FlowEvent[], FlowState["step"], number]>([
    ["cancel at step 1", [open, { type: "cancel" }], "idle", 0],
    ["cancel (scrim) at step 2", [open, { type: "continue" }, { type: "type", text: "מאשר" }, { type: "cancel" }], "idle", 0],
    ["back from step 2 returns to the warning", [open, { type: "continue" }, { type: "type", text: "מאשר" }, { type: "back" }], 1, 0],
    ["confirm without the word", [open, { type: "continue" }, { type: "confirm" }], 2, 0],
    ["confirm with a partial word", [open, { type: "continue" }, { type: "type", text: "מאש" }, { type: "confirm" }], 2, 0],
    ["confirm is unreachable from step 1", [open, { type: "confirm" }], 1, 0],
    ["exact word (outer spaces ignored) writes once", [open, { type: "continue" }, { type: "type", text: " מאשר " }, { type: "confirm" }], "saving", 1],
    ["a double tap still writes once", [open, { type: "continue" }, { type: "type", text: "מאשר" }, { type: "confirm" }, { type: "confirm" }], "saving", 1],
    ["settled closes the flow", [open, { type: "continue" }, { type: "type", text: "מאשר" }, { type: "confirm" }, { type: "settled" }], "idle", 1],
    ["a second open while one is running is ignored", [open, { type: "open", change: { kind: "avatars", to: false } }], 1, 0],
  ])("%s", (_, events, step, writes) => {
    const r = run(events);
    expect(r.state.step).toBe(step);
    expect(r.writes).toHaveLength(writes);
    if (writes) expect(r.writes[0]).toEqual(change);
  });
});

describe("patch for the write", () => {
  it("a level change keeps the other three levels", () => {
    const current = resolveDefaultFilterSettings("female");
    expect(patchOf({ kind: "level", group: "violence", from: 0, to: 2 }, current)).toEqual({
      contentLevels: { sex: 1, violence: 2, religion: 0, addictions: 0 },
    });
  });
});

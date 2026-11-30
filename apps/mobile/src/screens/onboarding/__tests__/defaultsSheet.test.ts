import { describe, expect, it } from "vitest";
import { defaultsSheetModel } from "../defaultsSheet";

describe("onboarding step 3 sheet (ADR 0028)", () => {
  it.each([
    ["male", ["מוסתר", "מוסתר", "מוסתר", "מוסתר"], "לא יוצגו לך תמונות שמופיעות בהן נשים. אפשר לשנות בכל עת בהגדרות."],
    ["female", ["חלקי", "מוסתר", "מוסתר", "מוסתר"], "יוצגו לך נשים בלבוש צנוע בלבד. אפשר לשנות בכל עת בהגדרות."],
  ] as const)("%s: levels from resolveDefaultFilterSettings", (gender, levels, footer) => {
    const m = defaultsSheetModel(gender);
    expect(m.rows.map((r) => r.level)).toEqual(levels);
    expect(m.footer).toBe(footer);
  });

  it("same four rows, in the same order, for both genders (invariant #4)", () => {
    const labels = (g: "male" | "female") => defaultsSheetModel(g).rows.map((r) => r.label);
    expect(labels("male")).toEqual(["נשים", "אלימות", "סמלים דתיים", "התמכרויות"]);
    expect(labels("female")).toEqual(labels("male"));
  });
});

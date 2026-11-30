import { describe, expect, it } from "vitest";
import { lastDays, pct, type ClassificationLogRow, type DashDay } from "../api/dash";
import { answer, dur, model, outcome } from "../pages/admin/DashboardPages";

describe("dashboard formatting (lab values)", () => {
  it.each([
    [0.71, "71%"], [0.036, "3.6%"], [0.0005, "0.05%"], [0.00107, "0.1%"], [0.996, "100%"], [0, "0%"], [null, "—"],
  ] as const)("pct(%s) = %s", (r, s) => expect(pct(r)).toBe(s));

  it.each([
    [0.01, "0.01 שנ׳"], [2.43, "2.4 שנ׳"], [48.2, "48 שנ׳"], [720, "12 דק׳"], [4320, "1 ש׳ 12 דק׳"], [7200, "2 ש׳"], [null, "—"],
  ] as const)("dur(%s) = %s", (s, t) => expect(dur(s)).toBe(t));

  const Z = { sex: 0, violence: 0, religion: 0, addictions: 0 } as const;
  const r = (over: Partial<ClassificationLogRow>): ClassificationLogRow => ({
    id: "s", at: "", media_item_id: "m", provider: "anthropic", model_id: "claude-haiku-5-5", escalated_model_id: null, copy_of: null,
    verdict: "levels", confidence: 0.9, levels: Z, outcome: "general", latency_ms: 1, ...over,
  });
  it("model column: primary, primary → escalation, or dedupe", () => {
    expect([r({}), r({ escalated_model_id: "claude-sonnet-5-5" }), r({ provider: "dedupe", model_id: null })].map(model)).toEqual(
      ["haiku-5-5", "haiku-5-5 → sonnet-5-5", "dedupe"]
    );
  });
  it.each([
    [r({}), "הכול 0", "כללי"],
    [r({ levels: { ...Z, violence: 1 } }), "אלימות 1", "מסונן"],
    [r({ levels: { ...Z, sex: 1, religion: 2 }, outcome: "contains_women" }), "נשים 1 · סמלים דתיים 2", "מסונן"],
    [r({ levels: { ...Z, sex: "uncertain" }, outcome: "pending_review" }), "לא בטוח", "לבדיקה"],
    [r({ verdict: "refused", levels: null, outcome: "pending_review" }), "סירוב", "לבדיקה"],
    [r({ verdict: "duplicate", copy_of: "m_40aa", outcome: "removed", levels: null }), "עותק של m_40aa", "הוסר"],
  ])("log row %#: answer and outcome", (row, a, o) => expect([answer(row), outcome(row)]).toEqual([a, o]));
});

it("lastDays sums the newest days only", () => {
  const day = (n: number, sla?: [number, number]): DashDay => ({ day: `d${n}`, intake: {}, sla: sla ? { urgent: sla } : {}, signups: n, posts: 0, reports: 1 });
  const t = lastDays([day(1, [5, 5]), day(2, [1, 2]), day(3)], 2);
  expect([t.sla.urgent, t.sla.images, t.signups, t.reports, t.days.length]).toEqual([[1, 2], [0, 0], 5, 2, 2]);
});

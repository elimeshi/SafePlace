/**
 * Dev-only dashboard data (`?fixture=aDashboard|aReviewers|aClassifier`): the
 * lab's sample numbers. Reviewer names are the lab's fictional staff.
 */
import type { CaseLane } from "../api/admin";
import type { ClassificationLogRow, DashApi, DashDay, DashOps } from "../api/dash";

const never = () => new Promise<never>(() => {});
const iso = (d: Date) => d.toISOString().slice(0, 10);

/** 30 days ending on the last Saturday, so the newest 7 read א…ש as in the lab. */
function days(): DashDay[] {
  const end = new Date();
  end.setUTCHours(12, 0, 0, 0);
  end.setUTCDate(end.getUTCDate() - ((end.getUTCDay() + 1) % 7));
  // Lab bars: [urgent, images, standard, appeals] for א…ש.
  const week = [[3, 40, 12, 1], [2, 52, 15, 2], [4, 47, 11, 1], [1, 61, 18, 3], [3, 58, 16, 2], [2, 39, 9, 1], [0, 6, 2, 0]];
  // Lab SLA: 92 / 97 / 99 / 100 % over the week.
  const sla: Partial<Record<CaseLane, [number, number]>> = { urgent: [23, 25], images: [97, 100], standard: [99, 100], appeals: [12, 12] };
  return Array.from({ length: 30 }, (_, i) => {
    const t = new Date(end.getTime() - (29 - i) * 86_400_000);
    const v = i >= 23 ? week[i - 23]! : [1, 30, 8, 1];
    const last = i === 29;
    return {
      day: iso(t),
      intake: { urgent: v[0], images: v[1], standard: v[2], appeals: v[3] },
      sla: last ? sla : {},
      signups: last ? 41 : 30,
      posts: last ? 612 : 500,
      reports: last ? 23 : 20,
    };
  });
}

const OPS: () => DashOps = () => ({
  now: new Date().toISOString(),
  lanes: {
    urgent: { open: 2, late: 1, risk: 1, avg_wait_s: 1800, needs_senior: 0 },
    images: { open: 17, late: 0, risk: 0, avg_wait_s: 4320, needs_senior: 0 },
    standard: { open: 14, late: 0, risk: 0, avg_wait_s: 20000, needs_senior: 0 },
    appeals: { open: 3, late: 0, risk: 0, avg_wait_s: 90000, needs_senior: 1 },
  },
  stuck: 1,
  worker_lag_s: 48,
  users: 3482,
  days: days(),
  cost: { calls: 4210, escalations: 261, usd: 4.8, unpriced: 0 },
});

const reviewer = (id: number, name: string, h: number, n: number, skips: number, agree: number, changed: number, prohibited: number) => ({
  id: `00000000-0000-4000-8000-${String(id).padStart(12, "0")}`,
  name,
  active_hours: h,
  decisions: n,
  skips,
  agree,
  agree_of: 100,
  changed_on_appeal: changed,
  prohibited,
});

const at = (h: number, m: number, s: number) => {
  const d = new Date();
  d.setHours(h, m, s, 0);
  return d.toISOString();
};
const Z = { sex: 0, violence: 0, religion: 0, addictions: 0 };
const row = (a: string, id: string, model: string | null, verdict: ClassificationLogRow["verdict"], conf: number, levels: ClassificationLogRow["levels"], outcome: ClassificationLogRow["outcome"], ms: number, copy: string | null = null, esc: string | null = null): ClassificationLogRow => ({
  id: `s-${id}`, at: a, media_item_id: id, provider: model ? "anthropic" : "dedupe", model_id: model, escalated_model_id: esc, copy_of: copy, verdict, confidence: conf, levels, outcome, latency_ms: ms,
});
// Lab aClassifier log; the uncertain row shows no confidence (the pipeline stores 0 for an item sent to a human).
const LOG = () => [
  row(at(11, 4, 58), "m_51d2", "claude-haiku-5-5", "levels", 0.93, { ...Z, sex: 1 }, "contains_women", 2100),
  row(at(11, 4, 51), "m_51d1", null, "duplicate", 1, Z, "general", 10, "m_40aa"),
  row(at(11, 4, 40), "m_51d0", "claude-haiku-5-5", "levels", 0, { ...Z, sex: "uncertain" }, "pending_review", 5800, null, "claude-sonnet-5-5"),
  row(at(11, 4, 33), "m_51cf", "claude-haiku-5-5", "levels", 0.97, Z, "general", 1900),
  row(at(11, 4, 20), "m_51ce", "claude-haiku-5-5", "refused", 0, null, "pending_review", 1200),
  row(at(11, 4, 2), "m_51cd", "claude-haiku-5-5", "levels", 0.88, { ...Z, violence: 1 }, "general", 2300),
];

export function fixtureDashApi(name: string): DashApi {
  const fail = name === "aLoading" ? never : null;
  return {
    dashOps: async () => (fail ? fail() : OPS()),
    dashReviewers: async () => ({
      ai_mode: "blind_then_feedback",
      rows: [
        reviewer(1, "רחל אדלר", 31, 214, 6, 91, 2, 3),
        reviewer(2, "יוסף קליין", 28, 188, 3, 88, 1, 5),
        reviewer(3, "מרים שפירא", 24, 141, 11, 93, 0, 1),
        reviewer(4, "דניאל ברק", 12, 52, 2, 84, 3, 0),
      ],
    }),
    dashClassifier: async () => ({
      total: 4210,
      dedupe: 758,
      model: 3452,
      human: 107,
      refused: 7,
      escalated: 214,
      median_latency_s: 2.4,
      groups: {
        sex: { n: 10000, l0: 7100, l12: 2700, uncertain: 160, l3: 10 },
        violence: { n: 10000, l0: 9600, l12: 360, uncertain: 30, l3: 5 },
        religion: { n: 10000, l0: 9700, l12: 270, uncertain: 20, l3: 2 },
        addictions: { n: 10000, l0: 9800, l12: 190, uncertain: 10, l3: 0 },
      },
    }),
    classificationLog: async () => LOG(),
  };
}

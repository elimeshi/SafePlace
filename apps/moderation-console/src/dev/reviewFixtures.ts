/**
 * Dev-only review data (`?fixture=<lab screen>`, loaded only when
 * import.meta.env.DEV) so every review screen renders without a backend.
 * Rows and text follow the lab's fictional samples. Media is the lab's
 * abstract placeholder scene: never a photo, never a person.
 */
import { slaState } from "@safeplace/visibility-policy";
import type { HistoryRow, QueueRow, ReviewApi, ReviewTask } from "../api/review";
import { ReviewError } from "../api/review";
import type { TaskPreset } from "../pages/review/context";

const MIN = 60_000;
const ago = (m: number) => new Date(Date.now() - m * MIN).toISOString();
const ahead = (m: number) => new Date(Date.now() + m * MIN).toISOString();

type Row = [QueueRow["lane"], QueueRow["reason"], QueueRow["context_kind"], number, number, number, string?, string?];
// [lane, reason, context, media, minutes ago, minutes left, flag, report category] — lab QROWS.
const QROWS: Row[] = [
  ["urgent", "user_report", "group", 2, 66, -6, "", "dangerous_content"],
  ["urgent", "ai_refusal", "comment", 1, 51, 9],
  ["urgent", "ai_prohibited_content", "public", 1, 18, 42],
  ["images", "ai_medium_confidence", "public", 1, 190, 50, "mine"],
  ["images", "ai_classification_appeal", "group", 1, 120, 120],
  ["images", "user_report", "public", 3, 100, 140, "", "contains_women"],
  ["images", "ai_medium_confidence", "family", 1, 55, 185, "stuck"],
  ["images", "classification_failed", "message", 1, 40, 200, "other"],
  ["images", "ai_medium_confidence", "profile", 1, 22, 218],
  ["images", "ai_medium_confidence", "public", 1, 9, 231],
  // The lab's tab counts are 20 / 3 / 17: ten more image tasks below the fold.
  ...Array.from({ length: 10 }, (_, i): Row => ["images", "ai_medium_confidence", "public", 1, 8 - i * 0.5, 232 + i]),
];

const queue = (): QueueRow[] =>
  QROWS.map(([lane, reason, context_kind, media_count, a, left, flag, category], i) => ({
    id: `t${i + 1}`,
    lane,
    reason,
    created_at: ago(a),
    sla_due_at: ahead(left),
    context_kind,
    media_count,
    media_open: media_count,
    report_category: category ?? null,
    is_appeal: reason === "ai_classification_appeal",
    stuck: flag === "stuck",
    skip_count: flag === "stuck" ? 2 : 0,
    claimed: flag === "mine" || flag === "other",
    claimed_by_me: flag === "mine",
    claimed_until: flag === "mine" ? ahead(7.2) : flag === "other" ? ahead(5) : null,
    sla_state: slaState(new Date(ago(a)), new Date(ahead(left)), new Date(), [], 0.75),
  }));

function task(name: string, id: string): ReviewTask {
  const prohibited = name === "rTaskGraphic" || name === "rProhibited";
  const multi = name === "rTaskMulti";
  return {
    id,
    reason: prohibited ? "ai_prohibited_content" : "ai_medium_confidence",
    contextKind: "public",
    text: "בוקר טוב מהטיול המשפחתי בנחל 🙏 מזג אוויר מושלם",
    groupName: null,
    commentOn: null,
    uploaderLabel: "A",
    reporterLabel: null,
    reportCategory: null,
    reporterNote: null,
    uploaderNote: null,
    lane: prohibited ? "urgent" : "images",
    slaDueAt: ahead(170.5),
    claimedUntil: name === "rLockExpired" ? ago(0.1) : ahead(8.7),
    isAppeal: false,
    stuck: false,
    media: [{ id: "m2", contentType: "image/svg+xml" }],
    siblings: multi
      ? [
          { taskId: null, mediaId: "m1", position: 1, state: "decided" },
          { taskId: id, mediaId: "m2", position: 2, state: "mine" },
          { taskId: "t-m3", mediaId: "m3", position: 3, state: "claimable" },
        ]
      : [{ taskId: id, mediaId: "m2", position: 1, state: "mine" }],
  };
}

const SCENES = {
  street: ["#BFD3EA", "#8FA9CC", "#6E85AC", "#E9D9B8"],
  hills: ["#CFE6EE", "#9CC6B5", "#6FA48F", "#F5E7C8"],
} as const;

/** The lab's `scene()` placeholder, wrapped so it fills the frame like the lab's inline SVG. */
function scene(k: keyof typeof SCENES): string {
  const S = SCENES[k];
  const inner = `<svg viewBox="0 0 390 230" preserveAspectRatio="xMidYMid slice" width="100%" height="100%"><rect width="390" height="230" fill="${S[0]}"/><circle cx="300" cy="60" r="26" fill="${S[3]}" opacity=".9"/><path d="M0 170 Q90 110 180 150 T390 130 V230 H0Z" fill="${S[1]}"/><path d="M0 200 Q120 150 240 185 T390 175 V230 H0Z" fill="${S[2]}"/></svg>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 520 600" preserveAspectRatio="none">${inner}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

const at = (daysAgo: number, h: number, m: number) => {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  d.setHours(h, m, 0, 0);
  return d.toISOString();
};
const lv = (sex: 0 | 1 | 2, violence: 0 | 1 | 2, religion: 0 | 1 | 2, addictions: 0 | 1 | 2) => ({ sex, violence, religion, addictions });
const decision = (a: string, reason: HistoryRow["reason"], ctx: HistoryRow["context_kind"], over: Partial<HistoryRow>): HistoryRow => ({
  at: a,
  kind: "decision",
  task_id: a,
  reason,
  context_kind: ctx,
  levels: null,
  prohibited_group: null,
  skip_reason: null,
  copies: 0,
  appeal_state: null,
  ...over,
});
// Lab rHistory rows; the lab's "12.11" row is moved inside the 7-day range.
const HISTORY: HistoryRow[] = [
  decision(at(0, 11, 2), "ai_medium_confidence", "public", { levels: lv(1, 0, 0, 0) }),
  decision(at(0, 10, 57), "user_report", "group", { levels: lv(2, 0, 0, 0) }),
  decision(at(0, 10, 42), "ai_prohibited_content", "public", { prohibited_group: "violence", appeal_state: "pending" }),
  decision(at(1, 16, 20), "ai_classification_appeal", "comment", { levels: lv(0, 0, 0, 0) }),
  decision(at(1, 15, 48), "ai_medium_confidence", "family", { levels: lv(1, 0, 1, 0), appeal_state: "changed" }),
  decision(at(1, 15, 31), "ai_refusal", "message", { levels: lv(0, 1, 0, 0) }),
  decision(at(1, 15, 12), "classification_failed", "profile", { levels: lv(0, 0, 0, 0) }),
  decision(at(5, 9, 40), "ai_medium_confidence", "public", { kind: "skip", skip_reason: "need_other_opinion", copies: null }),
];

const never = () => new Promise<never>(() => {});

export function fixtureReviewApi(name: string): ReviewApi {
  return {
    enter: async () => {},
    list: async () => (name === "rLoading" ? never() : name === "rQueueEmpty" ? [] : queue()),
    claim: async () => ahead(10),
    release: async () => {},
    get: async (id) => {
      if (name === "rError") throw new ReviewError("network");
      return task(name, id);
    },
    mediaUrl: async () => scene(name === "rTaskRevealed" ? "hills" : "street"),
    logReveal: async () => {},
    decide: async () => ({ decision_id: "d1", copies: 2, ai_levels: { sex: 1, violence: "uncertain", religion: 0, addictions: 0 } }),
    skip: async () => false,
    history: async (limit, before) => HISTORY.filter((r) => !before || r.at < before).slice(0, limit),
  };
}

/** The lab's sample UI state per task screen (selected levels, reveal, open dialog). */
export function fixturePreset(name: string): TaskPreset {
  const levels = { sex: 1, violence: 0, religion: 0, addictions: 0 } as const;
  switch (name) {
    case "rTaskRevealed":
      return { levels, revealed: true, colour: true };
    case "rTaskMulti":
      return { levels: { sex: 0, violence: 0, religion: 1 }, focus: "addictions" };
    case "rProhibited":
      return { levels, dialog: "prohibited", prohibited: "violence" };
    case "rSkip":
      return { levels, dialog: "skip", skipReason: "need_other_opinion" };
    case "rFeedback":
      return {
        levels,
        revealed: true,
        feedback: { decision_id: "d1", copies: 2, ai_levels: { sex: 1, violence: "uncertain", religion: 0, addictions: 0 } },
      };
    default:
      return { levels };
  }
}

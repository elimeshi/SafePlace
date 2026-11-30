import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { CommentOn, ContentGroup, ContextKind } from "@safeplace/visibility-policy";
import type { DecideResult, ProhibitedGroup, ReviewApi, ReviewLane, SkipReason } from "../../api/review";
import { Icon, type IconName } from "../../components/Icon";
import type { Levels } from "../../components/LevelPicker";
import { Pill } from "../../components/Pill";
import { Shell, type ShellProps } from "../../components/Shell";
import { LANE_STYLE, reviewCopy } from "../../copy/review";


/** Dev fixtures only: the UI state a lab screen shows on first load. */
export interface TaskPreset {
  levels?: Levels;
  focus?: ContentGroup;
  revealed?: boolean;
  colour?: boolean;
  dialog?: "prohibited" | "skip";
  prohibited?: ProhibitedGroup;
  skipReason?: SkipReason;
  feedback?: DecideResult;
}

interface ReviewValue {
  api: ReviewApi;
  preset?: TaskPreset;
  /** The tasks count on the rail, from the last `review_list`. */
  count: number | null;
  setCount(n: number): void;
}

const Ctx = createContext<ReviewValue | null>(null);

export function ReviewProvider({ api, preset, children }: { api: ReviewApi; preset?: TaskPreset; children: ReactNode }) {
  const [count, setCount] = useState<number | null>(null);
  return <Ctx.Provider value={{ api, preset, count, setCount }}>{children}</Ctx.Provider>;
}

export function useReview(): ReviewValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useReview outside ReviewProvider");
  return v;
}

/** The review-area frame with the rail's task count. `ownCount`: the page sets the count itself (the queue). */
export function ReviewShell({ ownCount, ...props }: Omit<ShellProps, "area" | "counts"> & { ownCount?: boolean }) {
  const { api, count, setCount } = useReview();
  useEffect(() => {
    if (!ownCount && count === null) api.list(null, true).then((r) => setCount(r.length), () => {});
  }, [api, count, setCount, ownCount]);
  return <Shell area="review" counts={count ? { tasks: { n: count } } : undefined} {...props} />;
}

/** Re-renders every `ms` with the current time (countdowns). */
export function useNow(ms = 1000): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

const t = reviewCopy.time;

/** Lab duration text: "9 דק׳", "3 ש׳ 51 דק׳", "שעתיים". */
export function span(ms: number): string {
  const total = Math.max(1, Math.round(Math.abs(ms) / 60_000));
  if (total >= 48 * 60) return t.days(Math.floor(total / 1440));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return t.min(m);
  if (h === 2 && m === 0) return t.twoHours;
  return m === 0 ? t.hours(h) : `${t.hours(h)} ${t.min(m)}`;
}

/** "נותרו …" before the deadline, "באיחור …" after. */
export const dueText = (due: string, now: number) => {
  const left = Date.parse(due) - now;
  return left > 0 ? t.left(span(left)) : t.late(span(left));
};

/** m:ss of a claim countdown. */
export function clock(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export const LanePill = ({ lane }: { lane: ReviewLane }) => (
  <Pill color={LANE_STYLE[lane].c} bg={LANE_STYLE[lane].bg}>
    {reviewCopy.lanes[lane]}
  </Pill>
);

const CONTEXT_ICON: Record<ContextKind, IconName> = {
  public: "globe",
  followers: "users",
  group: "users",
  family: "family",
  message: "msg",
  profile: "user",
  comment: "comment",
};

/** Where the content was posted: icon + label (lab CTX). */
export const ContextLabel = ({
  kind,
  group,
  commentOn,
  children,
}: {
  kind: ContextKind;
  group?: string | null;
  commentOn?: CommentOn | null;
  children?: ReactNode;
}) => (
  <span style={{ display: "inline-flex", gap: 7, alignItems: "center" }}>
    <Icon name={CONTEXT_ICON[kind]} />
    {kind === "comment" && commentOn ? reviewCopy.commentOn[commentOn] : reviewCopy.context[kind]}
    {group ? ` · ${group}` : null}
    {children}
  </span>
);

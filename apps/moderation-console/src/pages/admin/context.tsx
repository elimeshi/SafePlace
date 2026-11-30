import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { CONTENT_GROUPS } from "@safeplace/visibility-policy";
import type { AdminApi, CaseKind, CaseLane, CaseRow, MediaChip } from "../../api/admin";
import { Icon } from "../../components/Icon";
import { Pill } from "../../components/Pill";
import { Shell, type ShellProps } from "../../components/Shell";
import { adminCopy as c, CASE_LANE_STYLE, KIND_STYLE, STATUS_STYLE } from "../../copy/admin";
import { reviewCopy } from "../../copy/review";

/** Dev fixtures only: the UI state an admin lab screen shows on first load. */
export interface AdminPreset {
  dialog?: "penalty" | "ban" | "minors" | "expand";
  /** Text already typed in the dialog's field (ban confirm, expand reason). */
  typed?: string;
  appeal?: { outcome: "uphold" | "reduce" | "overturn"; note: string };
  auditEntry?: number;
  /** The sibling-reports checkbox (lab aCaseReport shows it ticked). */
  together?: boolean;
}

interface AdminValue {
  api: AdminApi;
  preset?: AdminPreset;
  /** The cases count on the rail, from the last open `cases_list`; null refetches. */
  count: { n: number; hot: boolean } | null;
  setCount(rows: CaseRow[] | null): void;
}

const Ctx = createContext<AdminValue | null>(null);

export function AdminProvider({ api, preset, children }: { api: AdminApi; preset?: AdminPreset; children: ReactNode }) {
  const [count, set] = useState<AdminValue["count"]>(null);
  const setCount = useCallback(
    (rows: CaseRow[] | null) => set(rows && { n: rows.length, hot: rows.some((r) => r.lane === "urgent") }),
    []
  );
  return <Ctx.Provider value={{ api, preset, count, setCount }}>{children}</Ctx.Provider>;
}

export function useAdmin(): AdminValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAdmin outside AdminProvider");
  return v;
}

/** The admin-area frame with the rail's open-cases count. `ownCount`: the page sets it (the case list). */
export function AdminShell({ ownCount, ...props }: Omit<ShellProps, "area" | "counts"> & { ownCount?: boolean }) {
  const { api, count, setCount } = useAdmin();
  useEffect(() => {
    if (!ownCount && count === null) api.list().then(setCount, () => {});
  }, [api, count, ownCount, setCount]);
  return <Shell area="admin" counts={count ? { cases: count } : undefined} {...props} />;
}

// --- dates (lab formats) ---
const pad = (n: number) => String(n).padStart(2, "0");
const DAY = 86_400_000;
export const hm = (at: string) => {
  const d = new Date(at);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
/** "14.11" */
export const dm = (at: string) => {
  const d = new Date(at);
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}`;
};
/** "14.11.2026" */
export const dmy = (at: string) => `${dm(at)}.${new Date(at).getFullYear()}`;
/** "15.11.2026, 10:30" */
export const dmyhm = (at: string) => `${dmy(at)}, ${hm(at)}`;
/** "מרץ 2026" */
export const monthYear = (at: string) => `${c.months[new Date(at).getMonth()]} ${new Date(at).getFullYear()}`;
/** "03.2026" */
export const mmyyyy = (at: string) => `${pad(new Date(at).getMonth() + 1)}.${new Date(at).getFullYear()}`;
/** "היום 09:14", "אתמול 15:48", "14.11 08:52"; `seconds` adds ":ss" (audit log). */
export function when(at: string, now: number, seconds = false): string {
  const d = new Date(at);
  const time = seconds ? `${hm(at)}:${pad(d.getSeconds())}` : hm(at);
  const days = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / DAY);
  if (days === 0) return `${c.time.today} ${time}`;
  if (days === 1) return `${c.time.yesterday} ${time}`;
  return `${dm(at)} ${time}`;
}
/** Case numbers: the lab's "C-2041" are uuids here; the first 8 characters identify one. */
export const shortId = (id: string) => (id.length > 8 ? id.slice(0, 8) : id);
/** A 0..1 ratio as a whole percent; null stays null. */
export const pct = (r: number | null) => (r === null ? null : Math.round(r * 100));

// --- pills and chips ---
export const LanePill = ({ lane }: { lane: CaseLane | "patterns" }) => (
  <Pill color={CASE_LANE_STYLE[lane].c} bg={CASE_LANE_STYLE[lane].bg}>
    {c.lanes[lane]}
  </Pill>
);
/** An abuse-pattern case sits in the standard lane but has its own tab and colour (lab). */
export const rowLane = (r: { kind: CaseKind; lane: CaseLane }) => (r.kind === "abuse_pattern" ? "patterns" : r.lane);

export const KindPill = ({ kind }: { kind: CaseKind }) => (
  <Pill color={KIND_STYLE[kind].c} bg={KIND_STYLE[kind].bg} icon={KIND_STYLE[kind].icon}>
    {c.kinds[kind]}
  </Pill>
);

export function StatusPill({ state, until }: { state: "none" | "suspended" | "banned"; until?: string | null }) {
  const s = STATUS_STYLE[state];
  return (
    <Pill color={s.c} bg={s.bg} icon={"icon" in s ? s.icon : undefined}>
      {state === "none" ? c.status.active : state === "banned" ? c.status.banned : c.status.suspended(until ? `${dm(until)}, ${hm(until)}` : "")}
    </Pill>
  );
}

/** Account state from a profile row: banned, else suspended while the end is ahead. */
export const accountState = (status: string, suspendedUntil: string | null, now: number) =>
  status === "banned" ? "banned" : suspendedUntil && Date.parse(suspendedUntil) > now ? "suspended" : "none";

/** Media as a chip: numbers and levels, never a preview (fork 2). `label`: "תמונה" or "מדיה". */
export function MediaChipView({ chip, label = c.chip.image }: { chip: MediaChip; label?: string }) {
  const levels = chip.levels;
  const text = chip.removed
    ? c.chip.removed
    : levels
      ? CONTENT_GROUPS.map((g) => c.chip.level(reviewCopy.groups[g].short, levels[g])).join(" · ")
      : c.chip.separately;
  return (
    <span className="c-mchip">
      <Icon name="image" />
      {label} · {text}
    </span>
  );
}

/** Lab `.c-chip` filter ("סוג: הכול") backed by a native select laid over it, so the chip keeps the lab's width. */
export function ChipSelect<K extends string>({
  value,
  options,
  onChange,
}: {
  value: K;
  options: readonly (readonly [K, string])[];
  onChange: (v: K) => void;
}) {
  const current = options.find(([k]) => k === value)?.[1];
  return (
    <label className="c-chip" style={{ position: "relative" }}>
      {current}
      <select
        value={value}
        aria-label={current}
        onChange={(e) => onChange(e.target.value as K)}
        style={{ position: "absolute", inset: 0, opacity: 0, cursor: "pointer" }}
      >
        {options.map(([k, label]) => (
          <option key={k} value={k}>
            {label}
          </option>
        ))}
      </select>
    </label>
  );
}

const t = reviewCopy.time;
/** Case deadlines (lab aCases): "נותרו 11 דק׳", "נותרו 19 ש׳", "נותרו 2 ימים 20 ש׳", "באיחור 12 דק׳". */
export function caseDue(due: string, now: number): string {
  const left = Date.parse(due) - now;
  const mins = Math.max(1, Math.round(Math.abs(left) / 60_000));
  const h = Math.floor(mins / 60);
  const s =
    h === 0 ? t.min(mins) : h < 48 ? t.hours(h) : [c.time.days(Math.floor(h / 24)), h % 24 ? t.hours(h % 24) : ""].filter(Boolean).join(" ");
  return left > 0 ? t.left(s) : t.late(s);
}

import type { AccountRestriction, RestrictionContentRef } from "@safeplace/api-client";
import { accountWriteAllowed, type AccountState, type WriteAction } from "@safeplace/visibility-policy";
import { restrictionCopy as copy } from "./copy";

/**
 * Pure model of the restriction surfaces. Whether a write is allowed comes from
 * visibility-policy's accountWriteAllowed (the SQL mirror the database
 * enforces); this file only decides which surface shows it.
 */

export function accountStateOf(r: AccountRestriction): AccountState {
  return { status: r.state === "banned" ? "banned" : "active", suspendedUntil: r.until ? new Date(r.until) : null };
}

export const writeBlocked = (r: AccountRestriction | null, action: WriteAction, now: Date): boolean =>
  r !== null && !accountWriteAllowed(accountStateOf(r), action, now);

/** Which surface the app shows: the whole app, the app with the suspension banner, or the banned screen. */
export type RestrictionSurface = "none" | "suspended" | "banned";

export function restrictionSurface(r: AccountRestriction | null, now: Date): RestrictionSurface {
  if (r?.state === "banned") return "banned";
  // A suspension whose end has passed shows nothing, even before the server is asked again.
  return writeBlocked(r, "post", now) ? "suspended" : "none";
}

/**
 * Enforcement failures reach the client as RLS denials (42501, "violates
 * row-level security policy") or the profile guard's "account restricted".
 * The api-client keeps only the message, so this matches the message.
 */
const ENFORCEMENT = /row-level security|account restricted|42501/i;

export function isEnforcementError(e: unknown): boolean {
  const m = e instanceof Error ? e.message : typeof e === "string" ? e : "";
  return ENFORCEMENT.test(m);
}

/**
 * Where a failed write of `action` goes, given the restriction fetched after
 * it failed. Other RLS denials (not a member, …), and writes the restriction
 * allows (a suspended user may report or mute), keep their generic error.
 */
export function writeFailureSurface(
  e: unknown,
  fresh: AccountRestriction | null,
  action: WriteAction,
  now: Date
): "sheet" | "banned" | "generic" {
  if (!isEnforcementError(e)) return "generic";
  if (restrictionSurface(fresh, now) === "banned") return "banned";
  return writeBlocked(fresh, action, now) ? "sheet" : "generic";
}

// --- display -------------------------------------------------------------------------

const pad = (n: number) => String(n).padStart(2, "0");
const dayMonth = (d: Date) => `${d.getDate()}.${d.getMonth() + 1}`;
const fullDate = (d: Date) => `${dayMonth(d)}.${d.getFullYear()}`;
const clock = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const weekday = (d: Date) => copy.weekdays[d.getDay()] ?? "";

/** Banner: "יום ראשון, 16.11" + "14:30" (device time zone). */
export const bannerUntil = (iso: string) => {
  const d = new Date(iso);
  return { day: `${weekday(d)}, ${dayMonth(d)}`, time: clock(d) };
};

/** Sheet row: "יום ראשון, 16.11.2026, 14:30". */
export const rowUntil = (iso: string) => {
  const d = new Date(iso);
  return `${weekday(d)}, ${fullDate(d)}, ${clock(d)}`;
};

export const rowDate = (iso: string) => fullDate(new Date(iso));

/** Cut at a word boundary within `max` characters and add "…". */
export function shorten(text: string, max = 20): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max + 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > 0 ? cut.slice(0, space) : text.slice(0, max)).trimEnd()}…`;
}

export function contentRefLine(ref: RestrictionContentRef): string {
  const d = dayMonth(new Date(ref.createdAt));
  const c = copy.contentRef;
  if (ref.kind === "profile_photo") return c.profilePhoto(d);
  if (ref.media) return { post: c.postMedia, comment: c.commentMedia, message: c.messageMedia }[ref.kind](d);
  const head = { post: c.post, comment: c.comment, message: c.message }[ref.kind](d);
  return ref.excerpt ? `${head}: "${shorten(ref.excerpt)}"` : head;
}

export const ruleName = (key: string | null) => (key && copy.rules[key]) || copy.ruleFallback;

/** The detail rows of the blocked sheet (suspended) or the banned screen. */
export function detailRows(r: AccountRestriction): Array<[string, string]> {
  const rows: Array<[string, string]> = [[copy.rows.reason, ruleName(r.ruleKey)]];
  if (r.contentRef) rows.push([copy.rows.because, contentRefLine(r.contentRef)]);
  if (r.state === "banned") {
    if (r.decidedAt) rows.push([copy.rows.since, rowDate(r.decidedAt)]);
  } else {
    if (r.until) rows.push([copy.rows.until, rowUntil(r.until)]);
    rows.push([copy.rows.allowed, copy.rows.allowedValue]);
  }
  return rows;
}

/** What the appeal area shows: the form, "received", "upheld", or nothing (overturned). */
export function appealArea(r: AccountRestriction, sentNow: boolean): "form" | "received" | "upheld" | "none" {
  if (sentNow || r.appealState === "pending") return "received";
  if (r.appealState === "none") return r.actionId ? "form" : "none";
  return r.appealState === "upheld" ? "upheld" : "none";
}

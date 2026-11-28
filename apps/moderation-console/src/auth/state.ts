/**
 * The sign-in state machine and the area guard, kept pure so they are tested
 * without a browser. Every staff RPC re-checks role, active and aal2 in SQL;
 * this is the UI's defence in depth (CLAUDE.md invariant #2).
 */
import { staffAllowed, type StaffActor } from "@safeplace/visibility-policy";
import type { ConsoleMe, ConsoleSessionApi } from "../api/session";

/** `error`: the session could not be resolved (network); shown in place with a retry, never as the login form. */
export type AuthStep = "login" | "mfa" | "enroll" | "deactivated" | "not_staff" | "error" | "ready";

export interface SessionState {
  step: AuthStep;
  me?: ConsoleMe;
}

/**
 * Order matters: a non-staff (app) account is refused before it is ever asked
 * to enrol a TOTP factor, and a deactivated account is told so before 2FA.
 */
export async function resolveSession(api: ConsoleSessionApi): Promise<SessionState> {
  if (!(await api.hasSession())) return { step: "login" };
  const me = await api.me();
  if (me.role === null) return { step: "not_staff", me };
  if (!me.active) return { step: "deactivated", me };
  if (me.aal !== "aal2") return { step: (await api.hasVerifiedTotp()) ? "mfa" : "enroll", me };
  return { step: "ready", me };
}

export const AUTH_PATH: Readonly<Record<Exclude<AuthStep, "ready" | "error">, string>> = {
  login: "/login",
  not_staff: "/login",
  mfa: "/login/mfa",
  enroll: "/login/enroll",
  deactivated: "/login/deactivated",
};

export type Area = "review" | "admin";

/** Where a signed-in staff member may go: an admin enters the review area only after the warning (fork 1). */
export function areaAccess(me: ConsoleMe, area: Area): "ok" | "no_access" | "enter_review" {
  if (me.role === null) return "no_access";
  const actor: StaffActor = {
    userId: "",
    role: me.role,
    active: me.active,
    aal: me.aal,
    reviewEntryAcknowledged: me.review_entered,
  };
  if (area === "admin") return staffAllowed(actor, "admin") ? "ok" : "no_access";
  if (!staffAllowed(actor, "reviewer")) return "no_access";
  return actor.role === "reviewer" || actor.reviewEntryAcknowledged ? "ok" : "enter_review";
}

export const homePath = (me: ConsoleMe) => (me.role === "reviewer" ? "/review" : "/admin");

/** After sign-in: back to the deep link that sent the user to /login, if their role may open it. */
export function returnPath(me: ConsoleMe, from: unknown): string {
  if (typeof from === "string") {
    const area: Area | null = /^\/admin(\/|$|\?)/.test(from) ? "admin" : /^\/review(\/|$|\?)/.test(from) ? "review" : null;
    if (area && areaAccess(me, area) === "ok") return from;
  }
  return homePath(me);
}

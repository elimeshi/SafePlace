/**
 * Staff invites (Phase 8 plan §4.2 "Staff invite", fork 5).
 *
 * `issueStaffLink` creates or reuses a dedicated staff auth account
 * (app_metadata.staff = true, so handle_new_user gives it no profile), writes
 * staff.members, and returns a one-time link: an invite, a recovery link when
 * onboarding was never finished (no verified 2FA factor), or none when the
 * account is already active or deactivated. No email is sent (no SMTP,
 * backlog §D). Used by scripts/bootstrap-staff.ts and by POST /staff/invite.
 *
 * `createStaffInviteHandler` is that route, beside GET /review/media in the
 * same deploy (Request → Response, ADR 0009). The caller's JWT must belong to
 * an active senior admin at aal2, checked by running console.me() with that
 * JWT; everything after runs with the service role. A caller who is not a
 * senior admin is refused before the body is read, so nothing tells them
 * whether an email has an account.
 */
import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import type { StaffRole } from "@safeplace/visibility-policy";

export const STAFF_INVITE_PATH = "/staff/invite";
export const STAFF_ROLES: readonly StaffRole[] = ["reviewer", "admin", "senior_admin"];

export type StaffLink =
  | { status: "invite" | "recovery"; role: StaffRole; link: string }
  | { status: "active" | "inactive"; role: StaffRole };

export interface StaffLinkRequest {
  email: string;
  role: StaffRole;
  displayName: string;
  /** Where the link lands: `<console>/login/set-password` (must be in Auth's redirect allow-list). */
  redirectTo?: string;
  /** The senior admin inviting; omitted only by the bootstrap script. */
  invitedBy?: string;
}

/**
 * `not_eligible`: the email belongs to an app account. `forbidden`: the inviter
 * is no longer an active senior admin. `senior_account`: the email is an
 * existing senior admin, who is never re-linked from the console.
 */
export class StaffInviteError extends Error {
  constructor(readonly code: "not_eligible" | "forbidden" | "senior_account") {
    super(code);
  }
}

export async function issueStaffLink(supabase: SupabaseClient, req: StaffLinkRequest): Promise<StaffLink> {
  const admin = supabase.auth.admin;
  let user = await findUserByEmail(supabase, req.email);
  if (!user) {
    const { data, error } = await admin.createUser({ email: req.email, app_metadata: { staff: true } });
    if (error) throw new Error(`creating auth user: ${error.message}`);
    user = data.user;
  }

  // Opening the invite confirms the email, so "confirmed" alone does not mean onboarded:
  // without a verified TOTP factor the password may never have been set.
  const confirmed = Boolean(user.email_confirmed_at);
  let onboarded = false;
  if (confirmed) {
    const { data: factors, error: factorsError } = await admin.mfa.listFactors({ userId: user.id });
    if (factorsError) throw new Error(`listing MFA factors: ${factorsError.message}`);
    onboarded = factors.factors.some((f) => f.status === "verified");
  }

  // The console path: SQL decides the link (and refuses an existing senior admin) and audits it.
  // The bootstrap path (no inviter) decides here, so a first senior admin can finish onboarding.
  const moderation = supabase.schema("moderation");
  const { data, error } = req.invitedBy
    ? await moderation.rpc("staff_invite_member", {
        p_inviter: req.invitedBy,
        p_user_id: user.id,
        p_role: req.role,
        p_display_name: req.displayName,
        p_confirmed: confirmed,
        p_onboarded: onboarded,
      })
    : await moderation.rpc("staff_upsert_member", { p_user_id: user.id, p_role: req.role, p_display_name: req.displayName });
  if (error) {
    if (error.code === "22023") throw new StaffInviteError("not_eligible");
    if (error.code === "42501") throw new StaffInviteError("forbidden");
    if (error.code === "55000") throw new StaffInviteError("senior_account");
    throw new Error(`writing staff.members: ${error.message}`);
  }
  const member: { role: StaffRole; active: boolean; link: "invite" | "recovery" | "none" } = req.invitedBy
    ? (data as { role: StaffRole; active: boolean; link: "invite" | "recovery" | "none" })
    : { role: data as StaffRole, active: true, link: onboarded ? "none" : confirmed ? "recovery" : "invite" };
  if (member.link === "none") return { status: member.active ? "active" : "inactive", role: member.role };

  const type = member.link;
  const { data: link, error: linkError } = await admin.generateLink({
    type,
    email: req.email,
    options: { redirectTo: req.redirectTo },
  });
  if (linkError) throw new Error(`generating ${type} link: ${linkError.message}`);
  return { status: type, role: member.role, link: link.properties.action_link };
}

// shortcut: pages through every auth user; fine for a staff-sized project, use an
// email lookup RPC if the project grows past a few thousand accounts.
async function findUserByEmail(supabase: SupabaseClient, email: string): Promise<User | undefined> {
  const perPage = 1000;
  for (let page = 1; ; page++) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage });
    if (error) throw new Error(`listing auth users: ${error.message}`);
    const found = data.users.find((u) => u.email?.toLowerCase() === email.toLowerCase());
    if (found || data.users.length < perPage) return found;
  }
}

// --- POST /staff/invite ---------------------------------------------------------------

export interface StaffCaller {
  userId: string;
  role: StaffRole | null;
  active: boolean;
  aal: string | null;
}

export interface StaffInviteBackend {
  /** The caller behind a JWT (console.me() run with it), or null when the token is not accepted. */
  caller(jwt: string): Promise<StaffCaller | null>;
  issue(req: StaffLinkRequest): Promise<StaffLink>;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function createStaffInviteHandler(options: {
  backend: StaffInviteBackend | null;
  /** The console's origin: the only one granted CORS, and where the link lands. */
  consoleOrigin: string | undefined;
}): (request: Request) => Promise<Response> {
  return async (request: Request): Promise<Response> => {
    const origin = request.headers.get("origin");
    const cors: Record<string, string> =
      options.consoleOrigin && origin === options.consoleOrigin
        ? { "access-control-allow-origin": origin, vary: "Origin" }
        : { vary: "Origin" };
    // The body can carry a one-time sign-in link: never cached anywhere.
    const reply = (body: unknown, status: number): Response =>
      new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json", "cache-control": "no-store", ...cors },
      });

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "access-control-allow-methods": "POST",
          "access-control-allow-headers": "authorization, content-type",
          ...cors,
        },
      });
    }
    if (request.method !== "POST") return reply({ error: "method not allowed" }, 405);
    if (!options.backend || !options.consoleOrigin) return reply({ error: "not configured" }, 503);

    const jwt = /^Bearer (\S+)$/.exec(request.headers.get("authorization") ?? "")?.[1];
    if (!jwt) return reply({ error: "unauthorized" }, 401);
    let caller: StaffCaller | null;
    try {
      caller = await options.backend.caller(jwt);
    } catch {
      return reply({ error: "invite failed" }, 500);
    }
    if (!caller) return reply({ error: "unauthorized" }, 401);
    if (caller.role !== "senior_admin" || !caller.active || caller.aal !== "aal2") {
      return reply({ error: "forbidden" }, 403);
    }

    let body: { email?: unknown; role?: unknown; display_name?: unknown };
    try {
      body = (await request.json()) as typeof body;
    } catch {
      return reply({ error: "invalid" }, 400);
    }
    const email = typeof body?.email === "string" ? body.email.trim() : "";
    const displayName = typeof body?.display_name === "string" ? body.display_name.trim() : "";
    const role = body?.role as StaffRole;
    if (!EMAIL.test(email) || email.length > 254 || !STAFF_ROLES.includes(role) || !displayName || displayName.length > 80) {
      return reply({ error: "invalid" }, 400);
    }

    try {
      const link = await options.backend.issue({
        email,
        role,
        displayName,
        invitedBy: caller.userId,
        redirectTo: `${options.consoleOrigin.replace(/\/+$/, "")}/login/set-password`,
      });
      return reply(link, 200);
    } catch (error) {
      if (error instanceof StaffInviteError) {
        return error.code === "forbidden" ? reply({ error: "forbidden" }, 403) : reply({ error: error.code }, 409);
      }
      // The message can name the email or the project; it stays out of the response and the log.
      console.error("[moderation-pipeline] staff invite failed");
      return reply({ error: "invite failed" }, 500);
    }
  };
}

/** The JWT's `sub`, read only after PostgREST accepted the same token (console.me()). */
function jwtSub(jwt: string): string | null {
  try {
    const part = jwt.split(".")[1]!.replace(/-/g, "+").replace(/_/g, "/");
    const sub = (JSON.parse(atob(part.padEnd(part.length + ((4 - (part.length % 4)) % 4), "="))) as { sub?: unknown }).sub;
    return typeof sub === "string" ? sub : null;
  } catch {
    return null;
  }
}

export function createSupabaseStaffInviteBackend(url: string, serviceRoleKey: string): StaffInviteBackend {
  const auth = { persistSession: false, autoRefreshToken: false };
  const service = createClient(url, serviceRoleKey, { auth });
  return {
    async caller(jwt) {
      // The service key passes the API gateway; PostgREST runs the call as the JWT's user.
      const asCaller = createClient(url, serviceRoleKey, { auth, global: { headers: { Authorization: `Bearer ${jwt}` } } });
      const { data, error } = await asCaller.schema("console").rpc("me");
      // PGRST3xx: PostgREST refused the token itself (malformed, bad signature, expired).
      if (error && /^PGRST3/.test(error.code ?? "")) return null;
      if (error) throw new Error("console.me failed");
      const sub = jwtSub(jwt);
      if (!data || !sub) return null;
      const me = data as { role: StaffRole | null; active: boolean; aal: string | null };
      return { userId: sub, role: me.role, active: me.active, aal: me.aal };
    },
    issue: (req) => issueStaffLink(service, req),
  };
}

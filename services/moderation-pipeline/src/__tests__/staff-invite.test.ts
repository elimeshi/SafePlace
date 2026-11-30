import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import {
  createStaffInviteHandler,
  issueStaffLink,
  StaffInviteError,
  type StaffCaller,
  type StaffInviteBackend,
} from "../staff-invite";

const CONSOLE = "https://console.example";
const SENIOR: StaffCaller = { userId: "u-senior", role: "senior_admin", active: true, aal: "aal2" };
const BODY = { email: "nechama@team.example", role: "reviewer", display_name: "נחמה לוין" };

function backend(caller: StaffCaller | null, issue: StaffInviteBackend["issue"] = async () => ({ status: "invite", role: "reviewer", link: "https://x/verify?token=t" })) {
  return { caller: vi.fn(async () => caller), issue: vi.fn(issue) };
}
const post = (body: unknown = BODY, auth: string | null = "Bearer jwt", origin = CONSOLE) =>
  new Request("https://worker.example/staff/invite", {
    method: "POST",
    headers: { origin, "content-type": "application/json", ...(auth ? { authorization: auth } : {}) },
    body: JSON.stringify(body),
  });
const handler = (b: StaffInviteBackend) => createStaffInviteHandler({ backend: b, consoleOrigin: CONSOLE });

describe("POST /staff/invite", () => {
  it("issues the link for an active senior admin at aal2, uncached, CORS to the console only", async () => {
    const b = backend(SENIOR);
    const res = await handler(b)(post());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "invite", role: "reviewer", link: "https://x/verify?token=t" });
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("access-control-allow-origin")).toBe(CONSOLE);
    expect(b.issue).toHaveBeenCalledWith({
      email: BODY.email,
      role: "reviewer",
      displayName: BODY.display_name,
      invitedBy: "u-senior",
      redirectTo: `${CONSOLE}/login/set-password`,
    });
    const evil = await handler(backend(SENIOR))(post(BODY, "Bearer jwt", "https://evil.example"));
    expect(evil.headers.get("access-control-allow-origin")).toBeNull();
  });

  it.each([
    ["no token", null, SENIOR, 401],
    ["a rejected token", "Bearer bad", null, 401],
    ["an admin", "Bearer jwt", { ...SENIOR, role: "admin" }, 403],
    ["a senior at aal1", "Bearer jwt", { ...SENIOR, aal: "aal1" }, 403],
    ["a deactivated senior", "Bearer jwt", { ...SENIOR, active: false }, 403],
  ] as const)("refuses %s before touching any account", async (_, auth, caller, status) => {
    const b = backend(caller as StaffCaller | null);
    const res = await handler(b)(post(BODY, auth));
    expect(res.status).toBe(status);
    expect(b.issue).not.toHaveBeenCalled();
  });

  it.each([
    ["a bad email", { ...BODY, email: "not-an-email" }],
    ["an unknown role", { ...BODY, role: "owner" }],
    ["no display name", { ...BODY, display_name: " " }],
  ])("answers 400 to %s", async (_, body) => {
    expect((await handler(backend(SENIOR))(post(body))).status).toBe(400);
  });

  it("maps an app account to 409 and any other failure to a bare 500", async () => {
    const app = await handler(backend(SENIOR, async () => { throw new StaffInviteError("not_eligible"); }))(post());
    expect([app.status, await app.json()]).toEqual([409, { error: "not_eligible" }]);
    const boom = await handler(backend(SENIOR, async () => { throw new Error("db at postgres://secret"); }))(post());
    expect(boom.status).toBe(500);
    expect(await boom.text()).not.toMatch(/secret/);
  });

  it("refuses when unconfigured, and answers the console's preflight", async () => {
    expect((await createStaffInviteHandler({ backend: null, consoleOrigin: CONSOLE })(post())).status).toBe(503);
    const pre = await handler(backend(SENIOR))(new Request("https://worker.example/staff/invite", { method: "OPTIONS", headers: { origin: CONSOLE } }));
    expect(pre.status).toBe(204);
    expect(pre.headers.get("access-control-allow-headers")).toContain("authorization");
  });
});

describe("issueStaffLink", () => {
  function fakeSupabase(user: { email_confirmed_at?: string } | null, member: { role: string; active: boolean; link: string }, verified = false) {
    const admin = {
      listUsers: vi.fn(async () => ({ data: { users: user ? [{ id: "u1", email: "a@b.c", ...user }] : [] }, error: null })),
      createUser: vi.fn(async () => ({ data: { user: { id: "u1", email: "a@b.c" } }, error: null })),
      mfa: { listFactors: vi.fn(async () => ({ data: { factors: verified ? [{ status: "verified" }] : [] }, error: null })) },
      generateLink: vi.fn(async ({ type }: { type: string }) => ({ data: { properties: { action_link: `link:${type}` } }, error: null })),
    };
    const rpc = vi.fn(async () => ({ data: member, error: null }));
    return { client: { auth: { admin }, schema: () => ({ rpc }) } as unknown as SupabaseClient, admin, rpc };
  }
  const req = { email: "a@b.c", role: "reviewer", displayName: "A", invitedBy: "u-senior" } as const;

  // The console path issues whatever link SQL decided, from the auth state it was given.
  it.each([
    ["a new email gets an invite", null, false, "invite", true, { status: "invite", link: "link:invite" }],
    ["an unfinished onboarding gets a recovery link", { email_confirmed_at: "2026-11-01" }, false, "recovery", true, { status: "recovery", link: "link:recovery" }],
    ["an enrolled member gets no link", { email_confirmed_at: "2026-11-01" }, true, "none", true, { status: "active" }],
    ["a deactivated member gets no link", {}, false, "none", false, { status: "inactive" }],
  ] as const)("%s", async (_, user, verified, link, active, expected) => {
    const f = fakeSupabase(user, { role: "reviewer", active, link }, verified);
    expect(await issueStaffLink(f.client, req)).toEqual({ role: "reviewer", ...expected });
    expect(f.admin.createUser).toHaveBeenCalledTimes(user ? 0 : 1);
    expect(f.rpc).toHaveBeenCalledWith(
      "staff_invite_member",
      expect.objectContaining({ p_inviter: "u-senior", p_user_id: "u1", p_confirmed: Boolean(user && "email_confirmed_at" in user), p_onboarded: verified })
    );
    expect(f.admin.generateLink).toHaveBeenCalledTimes(link === "none" ? 0 : 1);
  });

  it("maps SQL's refusal of an existing senior admin to a 409", async () => {
    const f = fakeSupabase({ email_confirmed_at: "2026-11-01" }, { role: "senior_admin", active: true, link: "recovery" });
    f.rpc.mockResolvedValueOnce({ data: null, error: { code: "55000", message: "senior" } } as never);
    const err = await issueStaffLink(f.client, req).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(StaffInviteError);
    const res = await createStaffInviteHandler({ backend: { caller: async () => SENIOR, issue: async () => { throw err; } }, consoleOrigin: CONSOLE })(post());
    expect([res.status, await res.json()]).toEqual([409, { error: "senior_account" }]);
    expect(f.admin.generateLink).not.toHaveBeenCalled();
  });
});

/**
 * Create (or reuse) a dedicated staff account and print its one-time invite
 * link (plan §4.2). Staff accounts carry app_metadata.staff = true from the
 * first insert, so handle_new_user gives them no profile.
 *
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... [CONSOLE_URL=https://console.example] \
 *     pnpm --filter @safeplace/moderation-pipeline bootstrap-staff <email> <role> [display name] [--redirect <console url>]
 *
 * A confirmed member with no verified 2FA factor (onboarding unfinished) gets a
 * recovery link instead. The link lands on <console url>/login/set-password (the URL must be in the
 * project's Auth redirect allow-list); without one it lands on the Site URL.
 *
 * staff.members is written through moderation.staff_upsert_member, which
 * refuses app accounts and leaves an existing member untouched. The logic is
 * shared with POST /staff/invite (src/staff-invite.ts).
 */
import { createClient } from "@supabase/supabase-js";
import type { StaffRole } from "@safeplace/visibility-policy";
import { issueStaffLink, STAFF_ROLES as ROLES } from "../src/staff-invite";

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const at = args.indexOf("--redirect");
  const consoleUrl = at >= 0 ? args.splice(at, 2)[1] : process.env.CONSOLE_URL;
  const [email, role, displayName = email] = args;
  if (!email?.includes("@") || !ROLES.includes(role as StaffRole)) {
    throw new Error(`usage: bootstrap-staff <email> <${ROLES.join("|")}> [display name] [--redirect <console url>]`);
  }
  // new URL() rejects a malformed console URL before any account is touched.
  const redirectTo = consoleUrl ? `${new URL(consoleUrl).href.replace(/\/+$/, "")}/login/set-password` : undefined;
  const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required");
  }
  if (!redirectTo) {
    console.warn("warning: no --redirect or CONSOLE_URL; the link lands on the project's Site URL, not the console's set-password page.");
  }
  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const result = await issueStaffLink(supabase, { email, role: role as StaffRole, displayName: displayName!, redirectTo });
  if (!("link" in result)) {
    console.log(
      `${email} is staff (${result.role}); the account is already ${result.status === "active" ? "active" : "deactivated"}, no link issued. ` +
        "Password resets for enrolled staff are out of scope for 8a."
    );
    return;
  }
  console.log(
    result.status === "invite"
      ? `${email} is staff (${result.role}). One-time invite link, pass it on privately:`
      : `${email} is staff (${result.role}); onboarding unfinished — new set-password link, pass it on privately:`
  );
  console.log(result.link);
}

main().catch((error) => {
  console.error("[bootstrap-staff] fatal:", error instanceof Error ? error.message : error);
  process.exit(1);
});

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
 * refuses app accounts and leaves an existing member untouched.
 */
import { createClient, type User } from "@supabase/supabase-js";
import type { StaffRole } from "@safeplace/visibility-policy";

const ROLES: readonly StaffRole[] = ["reviewer", "admin", "senior_admin"];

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
  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const admin = supabase.auth.admin;

  let user = await findUserByEmail(admin, email);
  if (!user) {
    const { data, error } = await admin.createUser({ email, app_metadata: { staff: true } });
    if (error) throw new Error(`creating auth user: ${error.message}`);
    user = data.user;
  }

  const { data: memberRole, error: memberError } = await supabase
    .schema("moderation")
    .rpc("staff_upsert_member", { p_user_id: user.id, p_role: role, p_display_name: displayName });
  if (memberError) throw new Error(`writing staff.members: ${memberError.message}`);

  // Opening the invite confirms the email, so "confirmed" alone does not mean onboarded:
  // without a verified TOTP factor the password may never have been set.
  let type: "invite" | "recovery" = "invite";
  if (user.email_confirmed_at) {
    const { data: factors, error: factorsError } = await admin.mfa.listFactors({ userId: user.id });
    if (factorsError) throw new Error(`listing MFA factors: ${factorsError.message}`);
    if (factors.factors.some((f) => f.status === "verified")) {
      console.log(
        `${email} is staff (${memberRole}); the account is already active, no link needed. ` +
          "Password resets for enrolled staff are out of scope for 8a."
      );
      return;
    }
    type = "recovery";
  }
  if (!redirectTo) {
    console.warn("warning: no --redirect or CONSOLE_URL; the link lands on the project's Site URL, not the console's set-password page.");
  }
  const { data: link, error: linkError } = await admin.generateLink({ type, email, options: { redirectTo } });
  if (linkError) throw new Error(`generating ${type} link: ${linkError.message}`);
  console.log(
    type === "invite"
      ? `${email} is staff (${memberRole}). One-time invite link, pass it on privately:`
      : `${email} is staff (${memberRole}); onboarding unfinished — new set-password link, pass it on privately:`
  );
  console.log(link.properties.action_link);
}

async function findUserByEmail(
  admin: ReturnType<typeof createClient>["auth"]["admin"],
  email: string
): Promise<User | undefined> {
  const perPage = 1000;
  for (let page = 1; ; page++) {
    const { data, error } = await admin.listUsers({ page, perPage });
    if (error) throw new Error(`listing auth users: ${error.message}`);
    const found = data.users.find((u) => u.email?.toLowerCase() === email.toLowerCase());
    if (found || data.users.length < perPage) return found;
  }
}

main().catch((error) => {
  console.error("[bootstrap-staff] fatal:", error instanceof Error ? error.message : error);
  process.exit(1);
});

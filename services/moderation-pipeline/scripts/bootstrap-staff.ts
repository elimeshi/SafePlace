/**
 * Create (or reuse) a dedicated staff account and print its one-time invite
 * link (plan §4.2). Staff accounts carry app_metadata.staff = true from the
 * first insert, so handle_new_user gives them no profile.
 *
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
 *     pnpm --filter @safeplace/moderation-pipeline bootstrap-staff <email> <role>
 */
import { createClient, type User } from "@supabase/supabase-js";
import type { StaffRole } from "@safeplace/visibility-policy";

const ROLES: readonly StaffRole[] = ["reviewer", "admin", "senior_admin"];

async function main(): Promise<void> {
  const [email, role] = process.argv.slice(2);
  if (!email?.includes("@") || !ROLES.includes(role as StaffRole)) {
    throw new Error(`usage: bootstrap-staff <email> <${ROLES.join("|")}>`);
  }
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
  } else if (user.app_metadata.staff !== true) {
    // An app account already has a profile; staff accounts must be dedicated (plan §2, fork 5).
    throw new Error(`${email} is an app account, not a staff account; use another email`);
  }

  const { error: memberError } = await supabase
    .schema("staff")
    .from("members")
    .upsert({ user_id: user.id, display_name: email, role }, { onConflict: "user_id" });
  if (memberError) throw new Error(`writing staff.members: ${memberError.message}`);

  if (user.email_confirmed_at) {
    console.log(`${email} is staff (${role}); the account is already active, no invite link needed.`);
    return;
  }
  const { data: link, error: linkError } = await admin.generateLink({ type: "invite", email });
  if (linkError) throw new Error(`generating invite link: ${linkError.message}`);
  console.log(`${email} is staff (${role}). One-time invite link, pass it on privately:`);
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

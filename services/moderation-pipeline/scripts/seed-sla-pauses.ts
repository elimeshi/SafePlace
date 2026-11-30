/**
 * Seed moderation.sla_pauses with every Shabbat and Yom Tov window (Jerusalem,
 * Israel schedule) over the next 12 months. Safe to re-run: windows already
 * present with the same start and end are skipped.
 *
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... pnpm --filter @safeplace/moderation-pipeline seed-sla-pauses
 */
import { createClient } from "@supabase/supabase-js";
import { shabbatWindows } from "../src/shabbat-windows";

async function main(): Promise<void> {
  const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required");
  }
  const pauses = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
    .schema("moderation")
    .from("sla_pauses");

  const from = new Date();
  const to = new Date(from);
  to.setFullYear(to.getFullYear() + 1);
  const windows = shabbatWindows(from, to);

  const { data: existing, error } = await pauses
    .select("starts_at, ends_at")
    .gt("ends_at", from.toISOString());
  if (error) throw new Error(`reading sla_pauses: ${error.message}`);
  // shortcut: no unique key on (starts_at, ends_at), so dedupe here; add one if admins start editing rows concurrently (8b).
  const key = (s: string | Date, e: string | Date) => `${new Date(s).getTime()}|${new Date(e).getTime()}`;
  const have = new Set(existing.map((r) => key(r.starts_at, r.ends_at)));

  const rows = windows
    .filter((w) => !have.has(key(w.startsAt, w.endsAt)))
    .map((w) => ({ starts_at: w.startsAt.toISOString(), ends_at: w.endsAt.toISOString(), label: w.label }));
  if (rows.length > 0) {
    const { error: insertError } = await pauses.insert(rows);
    if (insertError) throw new Error(`inserting sla_pauses: ${insertError.message}`);
  }
  console.log(`sla_pauses: ${windows.length} windows, ${rows.length} inserted, ${windows.length - rows.length} already present`);
}

main().catch((error) => {
  console.error("[seed-sla-pauses] fatal:", error instanceof Error ? error.message : error);
  process.exit(1);
});

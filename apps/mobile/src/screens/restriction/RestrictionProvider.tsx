import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AppState, KeyboardAvoidingView, Platform } from "react-native";
import { appealPenalty, getAccountRestriction, NO_RESTRICTION, type AccountRestriction } from "@safeplace/api-client";
import { supabase } from "@/lib/supabase";
import { fixtureSceneName } from "@/screens/feed/fixtures";
import { SheetHost } from "@/screens/feed/shell";
import { BannedScreen } from "./BannedScreen";
import { BlockedSheet } from "./BlockedSheet";
import { RestrictionContext, type RestrictionContextValue } from "./context";
import { FIXTURE_NOW, RESTRICTION_FIXTURES } from "./fixtures";
import { restrictionSurface, writeBlocked, writeFailureSurface } from "./model";

/** setTimeout's ceiling (~24.8 days); a longer suspension re-arms on the next render. */
const MAX_TIMER_MS = 2 ** 31 - 1;

/**
 * Loads `my_account_restriction()` once the user is signed in and owns the
 * three surfaces: a banned account sees only the banned screen (the whole app
 * is replaced); a suspended one gets the blocked sheet from any screen. The
 * database enforces every rule; this only decides what the user is shown, so
 * the app renders unrestricted at once and swaps when the answer arrives.
 */
export function RestrictionProvider({ children }: { children: ReactNode }) {
  const fixture = useMemo(() => {
    const name = fixtureSceneName();
    return name ? (RESTRICTION_FIXTURES[name] ?? null) : null;
  }, []);
  const inFixtures = fixtureSceneName() !== null;
  // Fixtures freeze the clock on the lab's day, so its 16.11.2026 suspension is still running.
  const now = useCallback(() => (inFixtures ? FIXTURE_NOW : new Date()), [inFixtures]);
  const [restriction, setRestriction] = useState<AccountRestriction>(fixture?.restriction ?? NO_RESTRICTION);
  const [sheetOpen, setSheetOpen] = useState(fixture?.sheetOpen ?? false);
  // Bumped when a suspension ends, so the surface is recomputed without a server round trip.
  const [clockTick, setClockTick] = useState(0);
  const current = useRef(restriction);
  current.current = restriction;

  const refresh = useCallback(async (): Promise<AccountRestriction> => {
    if (inFixtures) return current.current;
    try {
      const r = await getAccountRestriction(supabase);
      setRestriction(r);
      return r;
    } catch {
      // Unreadable: keep what we had; the database still refuses every blocked write.
      return current.current;
    }
  }, [inFixtures]);

  useEffect(() => {
    void refresh();
    // A ban or suspension decided while the app was in the background shows on return.
    const sub = AppState.addEventListener("change", (s) => s === "active" && void refresh());
    return () => sub.remove();
  }, [refresh]);

  const until = restriction.state === "suspended" ? restriction.until : null;
  useEffect(() => {
    if (!until || inFixtures) return;
    const ms = new Date(until).getTime() - Date.now();
    if (ms <= 0) return;
    const t = setTimeout(() => setClockTick((n) => n + 1), Math.min(ms + 1000, MAX_TIMER_MS));
    return () => clearTimeout(t);
  }, [until, inFixtures, clockTick]);

  const value = useMemo<RestrictionContextValue>(() => {
    const r = restriction;
    const openSheet = () => setSheetOpen(true);
    return {
      restriction: r,
      surface: restrictionSurface(r, now()),
      openSheet,
      guard: (action, fn) => (writeBlocked(r, action, now()) ? openSheet() : fn()),
      guardFresh: async (action) => {
        const fresh = await refresh();
        const blocked = writeBlocked(fresh, action, now());
        if (blocked) openSheet();
        return blocked;
      },
      handleWriteError: async (e, action) => {
        const s = writeFailureSurface(e, await refresh(), action, now());
        if (s === "sheet") openSheet();
        return s !== "generic";
      },
      refresh,
      appeal: inFixtures ? () => Promise.resolve() : (id, note) => appealPenalty(supabase, id, note),
    };
    // clockTick: recompute the surface when the suspension's end passes.
  }, [restriction, refresh, inFixtures, now, clockTick]);

  return (
    <RestrictionContext.Provider value={value}>
      {value.surface === "banned" ? <BannedScreen /> : children}
      {sheetOpen && value.surface === "suspended" ? (
        <SheetHost onDismiss={() => setSheetOpen(false)}>
          <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
            <BlockedSheet restriction={value.restriction} onClose={() => setSheetOpen(false)} initialDraft={fixture?.draft} />
          </KeyboardAvoidingView>
        </SheetHost>
      ) : null}
    </RestrictionContext.Provider>
  );
}

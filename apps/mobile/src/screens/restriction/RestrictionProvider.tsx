import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { KeyboardAvoidingView, Platform } from "react-native";
import { appealPenalty, getAccountRestriction, NO_RESTRICTION, type AccountRestriction } from "@safeplace/api-client";
import { supabase } from "@/lib/supabase";
import { Splash } from "@/session/Splash";
import { fixtureSceneName } from "@/screens/feed/fixtures";
import { SheetHost } from "@/screens/feed/shell";
import { BannedScreen } from "./BannedScreen";
import { BlockedSheet } from "./BlockedSheet";
import { RestrictionContext, type RestrictionContextValue } from "./context";
import { FIXTURE_NOW, RESTRICTION_FIXTURES } from "./fixtures";
import { restrictionSurface, writeBlocked, writeFailureSurface } from "./model";

/**
 * Loads `my_account_restriction()` once the user is signed in and owns the
 * three surfaces: a banned account sees only the banned screen (the whole app
 * is replaced); a suspended one gets the blocked sheet from any screen. The
 * database enforces every rule; this only decides what the user is shown.
 */
export function RestrictionProvider({ children }: { children: ReactNode }) {
  const fixture = useMemo(() => {
    const name = fixtureSceneName();
    return name ? (RESTRICTION_FIXTURES[name] ?? null) : null;
  }, []);
  const inFixtures = fixtureSceneName() !== null;
  // Fixtures freeze the clock on the lab's day, so its 16.11.2026 suspension is still running.
  const now = useCallback(() => (inFixtures ? FIXTURE_NOW : new Date()), [inFixtures]);
  const [restriction, setRestriction] = useState<AccountRestriction | null>(
    fixture?.restriction ?? (inFixtures ? NO_RESTRICTION : null)
  );
  const [sheetOpen, setSheetOpen] = useState(fixture?.sheetOpen ?? false);
  const current = useRef(restriction);
  current.current = restriction;

  const refresh = useCallback(async (): Promise<AccountRestriction> => {
    if (inFixtures) return current.current ?? NO_RESTRICTION;
    try {
      const r = await getAccountRestriction(supabase);
      setRestriction(r);
      return r;
    } catch {
      // Unreadable: show the app; the database still refuses every blocked write.
      const r = current.current ?? NO_RESTRICTION;
      setRestriction(r);
      return r;
    }
  }, [inFixtures]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const value = useMemo<RestrictionContextValue>(() => {
    const r = restriction ?? NO_RESTRICTION;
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
      handleWriteError: async (e) => {
        const s = writeFailureSurface(e, await refresh(), now());
        if (s === "sheet") openSheet();
        return s !== "generic";
      },
      refresh,
      appeal: inFixtures ? () => Promise.resolve() : (id, note) => appealPenalty(supabase, id, note),
    };
  }, [restriction, refresh, inFixtures, now]);

  if (restriction === null) return <Splash />;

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

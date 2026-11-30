import { useCallback, useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { getFilterSettings, updateFilterSettings } from "@safeplace/api-client";
import type { FilterSettings } from "@safeplace/visibility-policy";
import { EmptyState } from "@safeplace/ui";
import { theme } from "@/lib/theme";
import { supabase } from "@/lib/supabase";
import { useSession } from "@/session/SessionProvider";
import { StatusBand } from "@/screens/feed/shell";
import { applyChange, patchOf } from "./dangerous";
import { FeedPrefsBody, FilterBody, SettingsTopBar } from "./FilterParts";
import { filterCopy } from "./filterCopy";
import { useDangerousChange } from "./useDangerousChange";

/**
 * Settings → Content filter (`variant="filter"`, 06 §3.3) and Settings → Feed
 * preferences (`variant="feed"`, 06 §3.5). Both read the user's own
 * filter_settings and write every change through the double confirm (06 §4,
 * invariant #7) — the suggested-posts row is the same setting on both screens.
 * Visibility itself is never computed here: the feed and RLS read these values.
 */
export function FilterSettingsScreen({ variant }: { variant: "filter" | "feed" }) {
  const router = useRouter();
  const { user } = useSession();
  const { bottom } = useSafeAreaInsets();
  const userId = user?.id ?? "";
  const [settings, setSettings] = useState<FilterSettings | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    if (!userId) return;
    setFailed(false);
    getFilterSettings(supabase, userId).then(setSettings, () => setFailed(true));
  }, [userId]);
  useEffect(load, [load]);

  const flow = useDangerousChange({
    write: (change) =>
      settings ? updateFilterSettings(supabase, userId, patchOf(change, settings)) : Promise.reject(new Error("settings not loaded")),
    onWritten: (change) => setSettings((s) => (s ? applyChange(s, change) : s)),
    toastBottom: bottom + 28, // lab filterDone: 28 above the screen's bottom edge
  });

  const Body = variant === "filter" ? FilterBody : FeedPrefsBody;
  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }} testID={`settings-${variant}`}>
      <StatusBand />
      <SettingsTopBar title={variant === "filter" ? filterCopy.filterTitle : filterCopy.feedTitle} onBack={() => (router.canGoBack() ? router.back() : router.replace("/"))} />
      {settings ? (
        <ScrollView contentContainerStyle={{ paddingBottom: bottom + 24 }}>
          <Body settings={settings} onRequest={flow.request} />
        </ScrollView>
      ) : failed ? (
        <EmptyState
          variant="error"
          title={filterCopy.loadFailed.title}
          message={filterCopy.loadFailed.message}
          actionLabel={filterCopy.loadFailed.action}
          onAction={load}
        />
      ) : null}
      {flow.toast}
      {flow.sheet}
    </View>
  );
}

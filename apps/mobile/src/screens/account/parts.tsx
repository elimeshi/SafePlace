import { useCallback, useState, type ReactNode } from "react";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useFocusEffect } from "expo-router";
import { theme } from "@/lib/theme";
import { SheetHost, StatusBand } from "@/screens/feed/shell";

export { TopBar } from "@safeplace/ui";

/** Lab `.scroll` (`white`: the edit screens). */
export function Body({ children, white = false }: { children: ReactNode; white?: boolean }) {
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: white ? theme.colors.surface : theme.colors.background }}
      keyboardShouldPersistTaps="handled"
    >
      {children}
    </ScrollView>
  );
}

/**
 * A full-screen route of this slice: the status band, the screen, the bottom
 * inset, and its sheet in a Modal so the scrim covers everything (as in the lab).
 */
export function ScreenFrame({ children, sheet, onDismissSheet }: { children: ReactNode; sheet?: ReactNode; onDismissSheet?: () => void }) {
  const { bottom } = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background, paddingBottom: bottom }}>
      <StatusBand />
      {children}
      {sheet ? <SheetHost onDismiss={onDismissSheet}>{sheet}</SheetHost> : null}
    </View>
  );
}

export type Loaded<T> = { status: "loading" } | { status: "error" } | { status: "ready"; data: T };

/**
 * Loads on every focus: tab-navigator screens stay mounted, so a screen
 * revisited later (or returned to from a sub-page) re-reads instead of showing
 * what it had.
 */
export function useFocusLoad<T>(load: () => Promise<T>): [Loaded<T>, (data: T) => void, () => void] {
  const [state, setState] = useState<Loaded<T>>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  useFocusEffect(
    useCallback(() => {
      let live = true;
      load()
        .then((data) => live && setState({ status: "ready", data }))
        .catch(() => live && setState({ status: "error" }));
      return () => {
        live = false;
      };
      // attempt: the retry button.
    }, [load, attempt])
  );
  const set = useCallback((data: T) => setState({ status: "ready", data }), []);
  const retry = useCallback(() => {
    setState({ status: "loading" });
    setAttempt((n) => n + 1);
  }, []);
  return [state, set, retry];
}

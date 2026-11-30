import { useCallback, useState, type ReactNode } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useFocusEffect } from "expo-router";
import { Icon, arrowNames, rubik, useDirection } from "@safeplace/ui";
import { theme } from "@/lib/theme";
import { SheetHost, StatusBand } from "@/screens/feed/shell";
import { accountCopy as copy } from "./copy";

/** Lab `.topbar`: back, a title that takes the row, and an optional text action ("שמירה"). */
export function TopBar({
  title,
  onBack,
  action,
}: {
  title: string;
  onBack?: () => void;
  action?: { label: string; onPress?: () => void; dim?: boolean };
}) {
  const dir = useDirection();
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
        paddingTop: 2,
        paddingHorizontal: 8,
        paddingBottom: 8,
        minHeight: 52,
        backgroundColor: theme.colors.surface,
        borderBottomWidth: 1,
        borderBottomColor: theme.colors.ink100,
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={copy.backA11y}
        onPress={onBack}
        style={{ width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" }}
        testID="top-bar-back"
      >
        <Icon name={arrowNames(dir).back} size={22} color={theme.colors.ink700} />
      </Pressable>
      <Text numberOfLines={1} style={{ flex: 1, minWidth: 0, ...rubik(16.5), color: theme.colors.ink900 }} accessibilityRole="header">
        {title}
      </Text>
      {action ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: action.dim }}
          disabled={action.dim}
          onPress={action.onPress}
          style={{ paddingVertical: 8, paddingHorizontal: 10, opacity: action.dim ? 0.4 : 1 }}
          testID="top-bar-action"
        >
          <Text style={{ ...rubik(15), color: theme.colors.primary }}>{action.label}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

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

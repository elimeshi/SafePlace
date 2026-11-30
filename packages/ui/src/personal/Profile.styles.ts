import type { TextStyle, ViewStyle } from "react-native";
import { feedColors } from "@safeplace/design-tokens";
import { theme } from "../theme";
import { assistant, lh, rubik } from "../foundation/style";

/**
 * personal-lab.html `.phead.center` (Q1 centred), `.counts`, `.pbtns`/`.pbtn`,
 * `.ptabs` and `.pgrid` (Q4 2px). Every number is the lab's.
 */

export const PROFILE_AVATAR_SIZE = 88;

export function resolveProfileHeaderStyle(): {
  container: ViewStyle;
  name: TextStyle;
  bio: TextStyle;
  counts: ViewStyle;
  count: ViewStyle;
  countNumber: TextStyle;
  countLabel: TextStyle;
  buttons: ViewStyle;
} {
  return {
    container: { backgroundColor: theme.colors.surface, paddingTop: 12, paddingHorizontal: 18, alignItems: "center", gap: 7 },
    name: { ...rubik(20), color: theme.colors.ink900, textAlign: "center" },
    bio: { ...assistant(14.5), lineHeight: lh(14.5, 1.55), color: theme.colors.ink700, textAlign: "center", maxWidth: 340 },
    counts: { flexDirection: "row", justifyContent: "center", marginTop: 2 },
    count: { alignItems: "center", minWidth: 88, gap: 1 },
    countNumber: { ...rubik(17), fontVariant: ["tabular-nums"], color: theme.colors.ink900 },
    countLabel: { ...assistant(12.5, 600), color: theme.colors.ink400 },
    buttons: { flexDirection: "row", gap: 8, alignSelf: "stretch", paddingTop: 10, paddingBottom: 14 },
  };
}

/** `.pbtn.pri` (follow), `.pbtn.sec` (following / edit / about), `.pbtn.dis` (the greyed message, Q5). */
export type ProfileButtonKind = "primary" | "secondary" | "disabled";

export function resolveProfileButtonStyle(kind: ProfileButtonKind, narrow: boolean): {
  container: ViewStyle;
  label: TextStyle;
  iconColor: string;
} {
  const color = kind === "primary" ? theme.colors.white : kind === "secondary" ? theme.colors.primary : theme.colors.ink400;
  return {
    container: {
      ...(narrow ? { flexGrow: 0, flexShrink: 0, paddingHorizontal: 14 } : { flex: 1 }),
      height: 40,
      borderRadius: 14,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      backgroundColor:
        kind === "primary" ? theme.colors.primary : kind === "secondary" ? theme.colors.blue100 : theme.colors.background,
    },
    label: { ...rubik(14.5), color },
    iconColor: color,
  };
}

export const PROFILE_BUTTON_ICON_SIZE = 17;

export function resolveProfileTabStyle(active: boolean): { tab: ViewStyle; label: TextStyle; iconColor: string } {
  const color = active ? theme.colors.primary : theme.colors.ink400;
  return {
    tab: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      paddingTop: 11,
      paddingBottom: 10,
      borderBottomWidth: 2.5,
      borderBottomColor: active ? theme.colors.primary : "transparent",
    },
    label: { ...assistant(14, 600), color },
    iconColor: color,
  };
}

export const profileTabsBarStyle: ViewStyle = {
  flexDirection: "row",
  backgroundColor: theme.colors.surface,
  borderBottomWidth: 1,
  borderBottomColor: theme.colors.ink100,
};

/** Q4: three columns, 2px gutters. */
export const GRID_COLUMNS = 3;
export const GRID_GAP = 2;
export const gridTileGround = feedColors.mediaGround;

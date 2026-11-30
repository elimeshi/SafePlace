import type { TextStyle, ViewStyle } from "react-native";
import { feedColors, shadows } from "@safeplace/design-tokens";
import { theme } from "../theme";
import { assistant, lh, rubik } from "../foundation/style";

/**
 * personal-lab.html double confirm and short confirms: `.steps`, `.wic`,
 * `.sheet h4.center`, `.change`, `.sub.center`, `.tfield`, `.back-link`, and
 * the sheet `.cta` margins.
 */

export type ConfirmIconTone = "warning" | "danger";

export function resolveConfirmSheetStyle({ hasLead }: { hasLead: boolean }): {
  steps: ViewStyle;
  icon: ViewStyle;
  title: TextStyle;
  change: ViewStyle;
  changeText: TextStyle;
  changeFrom: TextStyle;
  body: TextStyle;
  bodyStrong: TextStyle;
  action: ViewStyle;
  actionGap: number;
  backLink: TextStyle;
} {
  return {
    steps: { flexDirection: "row", justifyContent: "center", gap: 6, paddingBottom: 12 },
    icon: { width: 52, height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center", alignSelf: "center", marginTop: 4, marginBottom: 6 },
    // A sheet with neither step dots nor an icon (unblock, sign out) drops its title to 12px from the grab.
    title: { ...rubik(16), color: theme.colors.ink900, textAlign: "center", paddingTop: hasLead ? 4 : 12, paddingHorizontal: 20, paddingBottom: 6 },
    change: {
      marginHorizontal: 20,
      marginBottom: 14,
      borderRadius: 14,
      backgroundColor: theme.colors.background,
      paddingVertical: 10,
      paddingHorizontal: 12,
      flexDirection: "row",
      flexWrap: "wrap",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
    },
    changeText: { ...assistant(13.5, 600), color: theme.colors.ink700 },
    changeFrom: { color: theme.colors.ink400, textDecorationLine: "line-through" },
    body: { ...assistant(14.5), lineHeight: lh(14.5, 1.6), color: theme.colors.ink700, textAlign: "center", paddingHorizontal: 26, paddingBottom: 14 },
    bodyStrong: { ...assistant(14.5, 700) },
    action: { marginTop: 4, marginHorizontal: 20 },
    actionGap: 10,
    backLink: { ...assistant(14.5, 600), color: theme.colors.ink500, textAlign: "center", paddingTop: 14 },
  };
}

export function resolveStepDotStyle(active: boolean): ViewStyle {
  return {
    width: active ? 22 : 7,
    height: 7,
    borderRadius: theme.radius.full,
    backgroundColor: active ? theme.colors.primary : theme.colors.border,
  };
}

/** `.wic`: amber for a setting change, red for a block (`style="background:#FBEAEA;color:danger"`). */
export function resolveConfirmIconTone(tone: ConfirmIconTone): { background: string; color: string } {
  return tone === "danger"
    ? { background: theme.colors.dangerSoft, color: theme.colors.danger }
    : { background: theme.colors.warningSoft, color: feedColors.reviewFg };
}

/** `.tfield` / `.tfield.on`: the word in Rubik 500. */
export function resolveTypedFieldStyle(active: boolean): { field: TextStyle; placeholderColor: string } {
  return {
    field: {
      ...rubik(18, 500),
      letterSpacing: 0.36,
      textAlign: "center",
      height: 54,
      marginTop: 4,
      marginHorizontal: 20,
      // Lab 14px collapses with the button's 4px top margin in CSS; RN adds margins, so 14 - 4.
      marginBottom: 10,
      borderRadius: 14,
      borderWidth: 1.5,
      borderColor: active ? theme.colors.primary : theme.colors.border,
      color: active ? theme.colors.ink900 : theme.colors.ink400,
      ...(active ? { boxShadow: shadows.focusRing } : null),
    },
    placeholderColor: theme.colors.ink400,
  };
}

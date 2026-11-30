import type { TextStyle, ViewStyle } from "react-native";
import { feedColors } from "@safeplace/design-tokens";
import { theme } from "../theme";
import { assistant, lh, rubik } from "../foundation/style";

/**
 * personal-lab.html Q3 flat lists (`.list-flat .lgroup` / `.lcard` / `.lrow`),
 * the `.soon` pill, Q2 level picker (`.list-flat .lvl` + `.rcard`), people rows
 * (`.prow`) and the `.note` banner.
 */

export function resolveSettingsGroupStyle(): { group: ViewStyle; title: TextStyle; card: ViewStyle } {
  return {
    group: { marginBottom: 12 },
    title: { ...assistant(12, 700), color: theme.colors.ink400, letterSpacing: 0.48, paddingTop: 8, paddingHorizontal: 20, paddingBottom: 8 },
    card: { backgroundColor: theme.colors.surface, borderTopWidth: 1, borderBottomWidth: 1, borderColor: theme.colors.ink100 },
  };
}

export interface SettingsRowStyleArgs {
  /** `.lrow.dis`: a "בקרוב" row — the tile and text fade, the pill does not. */
  disabled?: boolean;
  danger?: boolean;
  /** `.lrow + .lrow`: hairline above every row but the first. */
  divider?: boolean;
}

export function resolveSettingsRowStyle({ disabled = false, danger = false, divider = false }: SettingsRowStyleArgs): {
  row: ViewStyle;
  tile: ViewStyle;
  iconColor: string;
  text: ViewStyle;
  title: TextStyle;
  hint: TextStyle;
  value: TextStyle;
  chevronColor: string;
} {
  const fade = disabled ? { opacity: 0.5 } : null;
  return {
    row: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      paddingVertical: 12,
      paddingHorizontal: 20,
      minHeight: 54,
      ...(divider ? { borderTopWidth: 1, borderTopColor: theme.colors.ink100 } : null),
    },
    tile: {
      width: 34,
      height: 34,
      borderRadius: 11,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: danger ? theme.colors.dangerSoft : theme.colors.blue100,
      ...fade,
    },
    iconColor: danger ? theme.colors.danger : theme.colors.primary,
    text: { flex: 1, minWidth: 0, gap: 2, ...fade },
    title: { ...assistant(15.5), color: danger ? theme.colors.danger : theme.colors.ink900 },
    hint: { ...assistant(12.5), lineHeight: lh(12.5, 1.4), color: theme.colors.ink400 },
    value: { ...assistant(14), fontVariant: ["tabular-nums"], color: theme.colors.ink400 },
    chevronColor: theme.colors.ink400,
  };
}

export const SETTINGS_ICON_SIZE = 18;

/** `.soon` (22px) and the smaller one inside a profile button (`.pbtn .soon`, 18px). */
export function resolveSoonPillStyle(small: boolean): { pill: ViewStyle; label: TextStyle } {
  return {
    pill: {
      height: small ? 18 : 22,
      paddingHorizontal: small ? 6 : 9,
      borderRadius: theme.radius.full,
      backgroundColor: feedColors.neutralLabelBg,
      justifyContent: "center",
      flexShrink: 0,
    },
    label: { ...assistant(small ? 10.5 : 12, 600), color: feedColors.neutralLabelFg },
  };
}

export function resolveLevelPickerStyle(): {
  card: ViewStyle;
  title: TextStyle;
  option: ViewStyle;
  optionDivider: ViewStyle;
  radio: ViewStyle;
  text: ViewStyle;
  label: TextStyle;
  description: TextStyle;
} {
  return {
    card: {
      marginBottom: 10,
      backgroundColor: theme.colors.surface,
      borderTopWidth: 1,
      borderBottomWidth: 1,
      borderColor: theme.colors.ink100,
      paddingTop: 13,
      paddingBottom: 12,
      paddingHorizontal: 20,
    },
    title: { ...rubik(15.5), color: theme.colors.ink900, marginBottom: 10 },
    option: { flexDirection: "row", alignItems: "flex-start", gap: 10, paddingVertical: 9, paddingHorizontal: 2 },
    optionDivider: { borderTopWidth: 1, borderTopColor: theme.colors.ink100 },
    radio: { marginTop: 1 },
    text: { flex: 1, gap: 2 },
    label: { ...assistant(14.5, 600), color: theme.colors.ink900 },
    description: { ...assistant(13), lineHeight: lh(13, 1.45), color: theme.colors.ink500 },
  };
}

export function resolvePeopleRowStyle(divider: boolean): { row: ViewStyle; text: ViewStyle; name: TextStyle; subtitle: TextStyle } {
  return {
    row: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      paddingVertical: 10,
      paddingHorizontal: 18,
      backgroundColor: theme.colors.surface,
      ...(divider ? { borderTopWidth: 1, borderTopColor: theme.colors.ink100 } : null),
    },
    text: { flex: 1, minWidth: 0 },
    name: { ...rubik(15), color: theme.colors.ink900 },
    subtitle: { ...assistant(13), color: theme.colors.ink400 },
  };
}

export function resolveNoteBannerStyle(): { banner: ViewStyle; text: TextStyle; iconColor: string; iconSize: number } {
  return {
    banner: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      marginVertical: 10,
      marginHorizontal: 14,
      paddingVertical: 9,
      paddingHorizontal: 12,
      borderRadius: 12,
      backgroundColor: theme.colors.blue100,
    },
    text: { ...assistant(13), lineHeight: lh(13, 1.45), color: theme.colors.ink700, flexShrink: 1 },
    iconColor: theme.colors.primary,
    iconSize: 16,
  };
}

import type { TextStyle, ViewStyle } from "react-native";
import { shadows } from "@safeplace/design-tokens";
import { theme } from "../theme";
import { rubik } from "../foundation/style";

/**
 * Lab `.cta` / `.cta.secondary` / `.cta.danger`: radius 18, Rubik 600 16,
 * padding 14/26. Disabled is `.cta.dim`: opacity .4, no shadow.
 */
export type ActionButtonVariant = "primary" | "secondary" | "danger";

export function resolveActionButtonStyle(variant: ActionButtonVariant, disabled = false): { container: ViewStyle; label: TextStyle } {
  const base: ViewStyle = {
    borderRadius: 18,
    paddingVertical: 14,
    paddingHorizontal: 26,
    alignItems: "center",
    justifyContent: "center",
    ...(disabled ? { opacity: 0.4 } : null),
  };
  if (variant === "secondary") {
    return {
      container: { ...base, borderWidth: 1.5, borderColor: theme.colors.blue300, backgroundColor: "transparent" },
      label: { ...rubik(16), color: theme.colors.primary },
    };
  }
  return {
    container: {
      ...base,
      backgroundColor: variant === "danger" ? theme.colors.danger : theme.colors.primary,
      ...(variant === "primary" && !disabled ? { boxShadow: shadows.cta } : null),
    },
    label: { ...rubik(16), color: "#FFFFFF" },
  };
}

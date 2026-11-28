import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Icon, type IconName } from "./Icon";

/** Lab `.c-btn` (ported from design-reference Button). Disabled maps to the lab's `.dis` look. */
export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "pri" | "sec" | "ghost" | "dng" | "dng-o";
  small?: boolean;
  icon?: IconName;
  /** Keyboard shortcut hint, rendered as the lab's `<kbd>`. */
  kbd?: string;
  children?: ReactNode;
}

export function Button({ variant = "sec", small, icon, kbd, children, className, type = "button", ...rest }: ButtonProps) {
  const cls = ["c-btn", variant, small && "sm", className].filter(Boolean).join(" ");
  return (
    <button type={type} className={cls} {...rest}>
      {icon && <Icon name={icon} />}
      {children}
      {kbd && <kbd>{kbd}</kbd>}
    </button>
  );
}

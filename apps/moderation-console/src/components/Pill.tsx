import type { ReactNode } from "react";
import { Icon, type IconName } from "./Icon";

/** Lab `.c-pill`: colour pairs come from the caller (lane, kind, status tables in the copy/data layer). */
export function Pill({ color, bg, icon, children }: { color: string; bg: string; icon?: IconName; children: ReactNode }) {
  return (
    <span className="c-pill" style={{ color, background: bg }}>
      {icon && <Icon name={icon} />}
      {children}
    </span>
  );
}

export type SlaState = "ok" | "risk" | "late";

/** Lab `.c-sla`, the locked "countdown text" variant. `state` comes from visibility-policy `slaState`. */
export function SlaPill({ state, children }: { state: SlaState; children: ReactNode }) {
  return (
    <span className={`c-sla ${state}`}>
      <Icon name={state === "late" ? "alert" : "clock"} />
      {children}
    </span>
  );
}

/** Lab `.c-av`: initials only, never an image (plan §5.1). */
export function Avatar({ name, size = 36 }: { name: string; size?: number }) {
  return (
    <span className="c-av" style={{ width: size, height: size, fontSize: Math.round(size * 0.42) }}>
      {name.trim().charAt(0)}
    </span>
  );
}

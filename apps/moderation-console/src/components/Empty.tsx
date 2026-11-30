import type { CSSProperties, ReactNode } from "react";
import { Icon, type IconName } from "./Icon";

/** Lab `.c-empty`: empty, error and refusal states. `tone` tints the icon disc. */
export function Empty({
  icon,
  tone,
  title,
  body,
  children,
}: {
  icon: IconName;
  tone?: "ok" | "dng";
  title: ReactNode;
  body?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="c-empty">
      <span className={`ic${tone ? ` ${tone}` : ""}`}>
        <Icon name={icon} />
      </span>
      <h3>{title}</h3>
      {body && <p>{body}</p>}
      {children}
    </div>
  );
}

/** Lab `.c-sk` shimmer block; static under prefers-reduced-motion (console.css). */
export function Skeleton({ width, height = 14, radius }: { width: CSSProperties["width"]; height?: number; radius?: number }) {
  return <span className="c-sk" aria-hidden="true" style={{ width, height, borderRadius: radius }} />;
}

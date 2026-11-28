import { useEffect, useId, useRef, type ReactNode } from "react";
import { Icon, type IconName } from "./Icon";

function useEscapeAndFocus(onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  // Parents re-render often (countdowns) with a new onClose; focus moves only once, on open.
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close.current();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return ref;
}

/**
 * Lab `.c-scrim` + `.c-dialog`. Pass it as the Shell's `overlay` so it covers the
 * whole frame. No entrance animation (the lab has none), so nothing to reduce.
 */
export function Dialog({
  title,
  icon,
  tone,
  wide,
  width,
  light,
  footer,
  onClose,
  children,
}: {
  title: ReactNode;
  icon?: IconName;
  tone?: "dng" | "amb" | "ok";
  wide?: boolean;
  /** A lab width other than the two classes (aMinors: 720). */
  width?: number;
  /** Lighter scrim (lab rFeedback), the task stays readable behind it. */
  light?: boolean;
  footer?: ReactNode;
  onClose: () => void;
  children?: ReactNode;
}) {
  const ref = useEscapeAndFocus(onClose);
  const titleId = useId();
  return (
    <div className={`c-scrim${light ? " light" : ""}`} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={titleId} className={`c-dialog${wide ? " wide" : ""}`} style={width ? { width } : undefined}>
        <h2 id={titleId}>
          {icon && (
            <span className={`ic${tone ? ` ${tone}` : ""}`}>
              <Icon name={icon} />
            </span>
          )}
          {title}
        </h2>
        {children}
        {footer && <div className="foot">{footer}</div>}
      </div>
    </div>
  );
}

/** Lab `.c-drawer`, docked to the inline end (left in RTL). */
export function Drawer({
  title,
  closeLabel,
  onClose,
  children,
}: {
  title: ReactNode;
  closeLabel: string;
  onClose: () => void;
  children?: ReactNode;
}) {
  const ref = useEscapeAndFocus(onClose);
  const titleId = useId();
  return (
    <div ref={ref} tabIndex={-1} role="dialog" aria-labelledby={titleId} className="c-drawer">
      <h2 id={titleId}>
        {title}
        <button type="button" className="x" aria-label={closeLabel} onClick={onClose}>
          <Icon name="x" />
        </button>
      </h2>
      {children}
    </div>
  );
}

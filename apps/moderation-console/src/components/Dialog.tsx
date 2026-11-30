import { useEffect, useId, useRef, type ReactNode } from "react";
import { Icon, type IconName } from "./Icon";

const FOCUSABLE = 'a[href],button:not(:disabled),input:not(:disabled),textarea:not(:disabled),select:not(:disabled),[tabindex]:not([tabindex="-1"])';

/**
 * Escape closes; focus moves in on open (unless a child already took it, e.g.
 * autoFocus), Tab stays inside, and focus returns to the opener on close.
 */
function useEscapeAndFocus(onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  // Parents re-render often (countdowns) with a new onClose; focus moves only once, on open.
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const box = ref.current;
    if (box && !box.contains(document.activeElement)) box.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return close.current();
      if (e.key !== "Tab" || !box) return;
      const items = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)];
      if (items.length === 0) return e.preventDefault();
      const first = items[0]!;
      const last = items[items.length - 1]!;
      const at = document.activeElement;
      if (e.shiftKey && (at === first || at === box)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && at === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (opener?.isConnected) opener.focus();
    };
  }, []);
  return ref;
}

/** A click on the scrim closes, unless something was typed (it would be lost). */
const typedIn = (box: HTMLElement | null) =>
  [...(box?.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input:not([readonly]),textarea") ?? [])].some(
    (f) => f.type !== "checkbox" && f.type !== "radio" && f.value.trim() !== ""
  );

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
  error,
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
  /** A refusal shown above the buttons; the dialog stays open with what was typed. */
  error?: ReactNode;
  onClose: () => void;
  children?: ReactNode;
}) {
  const ref = useEscapeAndFocus(onClose);
  const titleId = useId();
  return (
    <div className={`c-scrim${light ? " light" : ""}`} onClick={(e) => e.target === e.currentTarget && !typedIn(ref.current) && onClose()}>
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
        {error && (
          <div className="c-banner red" role="alert">
            <Icon name="alert" />
            <span>{error}</span>
          </div>
        )}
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

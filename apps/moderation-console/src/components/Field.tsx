import { useId, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from "react";
import { Icon } from "./Icon";

/** Lab `.c-field` + `.c-input` (ported from design-reference TextField). */
export function Field({
  label,
  hint,
  multiline,
  ...rest
}: { label?: ReactNode; hint?: ReactNode; multiline?: boolean } & InputHTMLAttributes<HTMLInputElement> &
  TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const id = useId();
  return (
    <div className="c-field">
      {label && <label htmlFor={id}>{label}</label>}
      {multiline ? (
        <textarea id={id} className="c-input area" {...rest} />
      ) : (
        <input id={id} className="c-input" {...rest} />
      )}
      {hint && <span className="c-hint">{hint}</span>}
    </div>
  );
}

/** Lab `.c-check` (ported from design-reference Checkbox); the native input stays focusable. */
export function Check({
  checked,
  onChange,
  children,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  children: ReactNode;
}) {
  return (
    <label className="c-check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className={`bx${checked ? " on" : ""}`}>{checked && <Icon name="check" strokeWidth={3} />}</span>
      <span>{children}</span>
    </label>
  );
}

/** Lab `.c-radio` card; `danger` is the lab's `.dng` (red when selected). */
export function Radio({
  name,
  checked,
  onChange,
  title,
  description,
  danger,
}: {
  name: string;
  checked: boolean;
  onChange: () => void;
  title: ReactNode;
  description?: ReactNode;
  danger?: boolean;
}) {
  return (
    <label className={["c-radio", checked && "on", danger && "dng"].filter(Boolean).join(" ")}>
      <input type="radio" name={name} checked={checked} onChange={onChange} />
      <span className="dot" />
      <span>
        <b>{title}</b>
        {description && <em>{description}</em>}
      </span>
    </label>
  );
}

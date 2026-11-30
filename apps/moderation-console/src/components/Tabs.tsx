import type { ReactNode } from "react";

export interface TabItem<K extends string> {
  key: K;
  label: ReactNode;
  count?: number | string;
  /** Red count, as the lab's urgent lane. */
  hot?: boolean;
}

/** Lab `.c-tabs` (lane tabs). `end` is the lab's trailing slot (e.g. the "show stuck" check). */
export function Tabs<K extends string>({
  items,
  value,
  onChange,
  end,
}: {
  items: readonly TabItem<K>[];
  value: K;
  onChange: (key: K) => void;
  end?: ReactNode;
}) {
  return (
    <div className="c-tabs" role="tablist">
      {items.map((t) => (
        <button
          key={t.key}
          type="button"
          role="tab"
          aria-selected={t.key === value}
          className={t.key === value ? "on" : undefined}
          onClick={() => onChange(t.key)}
        >
          {t.label}
          {t.count !== undefined && <i className={`n${t.hot ? " hot" : ""}`}>{t.count}</i>}
        </button>
      ))}
      {end && <span className="end">{end}</span>}
    </div>
  );
}

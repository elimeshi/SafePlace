import { useId } from "react";
import { CONTENT_GROUPS, type ContentGroup } from "@safeplace/visibility-policy";
import { reviewCopy } from "../copy/review";

/** A reviewer picks 0–2 per group; level 3 is the separate "prohibited" verdict. */
export type PickLevel = 0 | 1 | 2;
export type Levels = Partial<Record<ContentGroup, PickLevel>>;

/** RTL: the left arrow moves toward the stricter (higher, visually left) level. */
const STEP: Readonly<Record<string, number>> = { ArrowLeft: 1, ArrowRight: -1 };

/**
 * Lab `.c-lv` (locked "segmented" picker): 4 groups × 0/1/2 with the rubric
 * line for the chosen level. Each group is a focusable radiogroup: Tab moves
 * between groups, 0/1/2 or the arrows set the focused one (plan §5.1).
 */
export function LevelPicker({
  value,
  focus,
  disabled,
  onFocus,
  onChange,
}: {
  value: Levels;
  focus: ContentGroup;
  disabled?: boolean;
  onFocus: (g: ContentGroup) => void;
  onChange: (g: ContentGroup, level: PickLevel) => void;
}) {
  const id = useId();
  return (
    <div className="c-lv">
      {CONTENT_GROUPS.map((g) => {
        const on = value[g];
        const copy = reviewCopy.groups[g];
        const set = (n: number) => {
          if (!disabled && n >= 0 && n <= 2) onChange(g, n as PickLevel);
        };
        return (
          <div key={g} className={`c-lvrow${focus === g ? " focus" : ""}`}>
            <div className="top">
              <span className="gname" id={`${id}-${g}`}>
                {copy.he}
              </span>
              <div
                className="c-seg"
                role="radiogroup"
                aria-labelledby={`${id}-${g}`}
                aria-disabled={disabled || undefined}
                tabIndex={disabled ? -1 : 0}
                onFocus={() => onFocus(g)}
                onKeyDown={(e) => {
                  if (/^[012]$/.test(e.key)) set(Number(e.key));
                  else if (e.key in STEP) set((on ?? (STEP[e.key]! > 0 ? -1 : 3)) + STEP[e.key]!);
                  else return;
                  e.preventDefault();
                }}
              >
                {([0, 1, 2] as const).map((n) => (
                  <span
                    key={n}
                    role="radio"
                    aria-checked={on === n}
                    className={on === n ? "on" : undefined}
                    onClick={() => {
                      set(n);
                      onFocus(g);
                    }}
                  >
                    {n}
                  </span>
                ))}
              </div>
            </div>
            <div className="desc">{on === undefined ? "" : copy.lv[on]}</div>
          </div>
        );
      })}
    </div>
  );
}

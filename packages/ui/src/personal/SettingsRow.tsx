import { Children, cloneElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { Icon, type IconName } from "../content/Icon";
import { useDirection } from "../foundation/direction";
import { Toggle } from "../forms/Toggle";
import { resolveSheetControlStyle } from "../sheets/Sheet.styles";
import { personalCopy } from "./copy";
import { SETTINGS_ICON_SIZE, resolveSettingsGroupStyle, resolveSettingsRowStyle, resolveSoonPillStyle } from "./Settings.styles";

/** Lab `.soon`: the grey "בקרוב" pill (`small` inside a profile button). */
export function SoonPill({ label = personalCopy.soon, small = false }: { label?: string; small?: boolean }) {
  const s = resolveSoonPillStyle(small);
  return (
    <View style={s.pill}>
      <Text style={s.label}>{label}</Text>
    </View>
  );
}

/** Lab `.radio` (22px ring, 11px dot), shared with the sheets. */
export function RadioMark({ checked }: { checked: boolean }) {
  const r = resolveSheetControlStyle("radio", checked);
  return <View style={r.box}>{checked ? <View style={r.dot} /> : null}</View>;
}

export interface SettingsRowProps {
  /** Omit for a hint-only row (privacy explanations under a radio group). */
  title?: string;
  hint?: string;
  /** Leading 34px tile (lab `.ico`). */
  icon?: IconName;
  /** Count / current value before the chevron (lab `.val`). */
  value?: string | number;
  /**
   * End of the row: a chevron that points to the end (default), nothing, a
   * toggle or a radio. The control only displays state — the row's `onPress`
   * makes the change, so a dangerous setting can route it through the confirm.
   */
  trailing?: "chevron" | "none" | { toggle: boolean } | { radio: boolean };
  /** Greyed "בקרוב" row (lab `.lrow.dis` + `.soon`): inert, the pill replaces the trailing. */
  soon?: boolean;
  soonLabel?: string;
  danger?: boolean;
  /** Set by SettingsGroup on every row but the first. */
  divider?: boolean;
  onPress?: () => void;
  testID?: string;
}

/** Lab `.list-flat .lrow`: one full-width settings / personal-area row (Q3). */
export function SettingsRow({
  title,
  hint,
  icon,
  value,
  trailing = "chevron",
  soon = false,
  soonLabel,
  danger = false,
  divider = false,
  onPress,
  testID,
}: SettingsRowProps) {
  const s = resolveSettingsRowStyle({ disabled: soon, danger, divider });
  const dir = useDirection();
  const toggle = typeof trailing === "object" && "toggle" in trailing ? trailing.toggle : undefined;
  const radio = typeof trailing === "object" && "radio" in trailing ? trailing.radio : undefined;
  let end: ReactNode = null;
  if (soon) end = <SoonPill label={soonLabel} />;
  else if (toggle !== undefined) end = <Toggle value={toggle} sheet readOnly />;
  else if (radio !== undefined) end = <RadioMark checked={radio} />;
  else if (trailing === "chevron") {
    end = <Icon name={dir === "rtl" ? "chevron-left" : "chevron-right"} size={SETTINGS_ICON_SIZE} color={s.chevronColor} />;
  }
  return (
    <Pressable
      accessibilityRole={toggle !== undefined ? "switch" : radio !== undefined ? "radio" : onPress ? "button" : undefined}
      accessibilityState={{ disabled: soon, checked: toggle ?? radio }}
      disabled={soon || !onPress}
      onPress={onPress}
      style={s.row}
      testID={testID}
    >
      {icon ? (
        <View style={s.tile}>
          <Icon name={icon} size={SETTINGS_ICON_SIZE} color={s.iconColor} />
        </View>
      ) : null}
      <View style={s.text}>
        {title ? <Text style={s.title}>{title}</Text> : null}
        {hint ? <Text style={s.hint}>{hint}</Text> : null}
      </View>
      {value != null && !soon ? <Text style={s.value}>{value}</Text> : null}
      {end}
    </Pressable>
  );
}

export interface SettingsGroupProps {
  /** Small caps-like heading above the rows (lab `.gt`). */
  title?: string;
  children: ReactNode;
}

/** Lab `.list-flat .lgroup`: a flat full-width block of rows with hairlines between them. */
export function SettingsGroup({ title, children }: SettingsGroupProps) {
  const s = resolveSettingsGroupStyle();
  const rows = Children.toArray(children).filter(isValidElement) as ReactElement<{ divider?: boolean }>[];
  return (
    <View style={s.group}>
      {title ? <Text style={s.title}>{title}</Text> : null}
      <View style={s.card}>{rows.map((row, i) => (i > 0 ? cloneElement(row, { divider: true }) : row))}</View>
    </View>
  );
}

import { Pressable, Text, View } from "react-native";
import { personalCopy } from "./copy";
import { resolveLevelPickerStyle } from "./Settings.styles";
import { RadioMark } from "./SettingsRow";

export interface LevelPickerProps {
  /** Group name — shared-types CONTENT_GROUP_LABELS_HE. */
  title: string;
  /** One line per level 0–2 (personalCopy.filter.descriptions[group]). */
  descriptions: readonly [string, string, string];
  value: number;
  /**
   * The level the user tapped. The picker never changes itself: the screen
   * routes the change through the double confirm (06 §4, invariant #7).
   */
  onSelect?: (level: number) => void;
  levelNames?: readonly [string, string, string];
}

/** Q2: one group card with three radio cards — every level's meaning visible without switching. */
export function LevelPicker({ title, descriptions, value, onSelect, levelNames = personalCopy.filter.levelNames }: LevelPickerProps) {
  const s = resolveLevelPickerStyle();
  return (
    <View style={s.card} accessibilityRole="radiogroup" accessibilityLabel={title}>
      <Text style={s.title}>{title}</Text>
      {levelNames.map((name, level) => (
        <Pressable
          key={name}
          accessibilityRole="radio"
          accessibilityState={{ checked: level === value }}
          disabled={!onSelect || level === value}
          onPress={() => onSelect?.(level)}
          style={[s.option, level > 0 ? s.optionDivider : null]}
        >
          <View style={s.radio}>
            <RadioMark checked={level === value} />
          </View>
          <View style={s.text}>
            <Text style={s.label}>{name}</Text>
            <Text style={s.description}>{descriptions[level]}</Text>
          </View>
        </Pressable>
      ))}
    </View>
  );
}

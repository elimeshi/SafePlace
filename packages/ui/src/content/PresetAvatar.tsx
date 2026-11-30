import { Text, View } from "react-native";
import { SvgXml } from "react-native-svg";
import { avatarFallbackInitial, resolvePresetAvatarStyle } from "./Avatar.styles";
import { presetSvg } from "./presets";

export interface PresetAvatarProps {
  /** 0–11; validate stored values with `isPresetIndex` first (Avatar does). */
  index: number;
  name?: string;
  size?: number;
  /** The gallery's chosen preset (`.pregrid .p.sel`). */
  selected?: boolean;
  testID?: string;
}

/** One of the 12 code-drawn presets with the user's initial on it (lab `avPreset`). */
export function PresetAvatar({ index, name = "", size = 44, selected = false, testID }: PresetAvatarProps) {
  const s = resolvePresetAvatarStyle(size, selected);
  return (
    <View style={s.disc} testID={testID}>
      <SvgXml xml={presetSvg(index)} width={size} height={size} style={{ position: "absolute", top: 0, start: 0 }} />
      <Text style={s.initial}>{avatarFallbackInitial(name)}</Text>
    </View>
  );
}

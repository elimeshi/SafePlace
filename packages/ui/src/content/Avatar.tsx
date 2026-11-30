import type { ReactNode } from "react";
import { Image, Text, View } from "react-native";
import { theme } from "../theme";
import { avatarFallbackInitial, resolveAvatarStyle } from "./Avatar.styles";
import { PresetAvatar } from "./PresetAvatar";
import { isPresetIndex } from "./presets";

export interface AvatarProps {
  /** Photo URI. Pass it only when the viewer may see it (canViewProfilePhoto); a filtered photo renders as "no photo" (legal #17). */
  src?: string;
  /** Code-drawn preset 0–11 (phase-5a decision 9); used when there is no `src`. Invalid ids fall back to the initial. */
  preset?: number | null;
  /** Stand-in drawn inside the disc instead of a photo (dev fixtures: the labs' abstract scenes, never a person). */
  slot?: ReactNode;
  name?: string;
  size?: number;
  /** Accent ring = unseen status in the stories rail (feed-spec §2.1.2). */
  ring?: boolean;
  ringColor?: string;
  testID?: string;
}

/**
 * Safe-Place Avatar (feed lab `.av`, personal lab `.avp`). Photo, else a
 * preset, else the first initial of `name` on a soft blue tint. The
 * optional `ring` is painted outside the disc, so the disc keeps `size`.
 */
export function Avatar({
  src,
  preset,
  slot,
  name = "",
  size = 44,
  ring = false,
  ringColor = theme.colors.accent,
  testID,
}: AvatarProps) {
  const { outer, image, initial } = resolveAvatarStyle({ size, ring, ringColor });
  return (
    <View style={outer} testID={testID}>
      {slot != null ? (
        <View style={[image, { overflow: "hidden" }]}>{slot}</View>
      ) : src ? (
        <Image
          accessibilityLabel={name || undefined}
          resizeMode="cover"
          source={{ uri: src }}
          style={image}
        />
      ) : isPresetIndex(preset) ? (
        <PresetAvatar index={preset} name={name} size={size} />
      ) : (
        <Text style={initial}>{avatarFallbackInitial(name)}</Text>
      )}
    </View>
  );
}

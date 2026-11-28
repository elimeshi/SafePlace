import { Pressable, Text, View } from "react-native";
import { Icon, assistant, lh, rubik } from "@safeplace/ui";
import { theme } from "@/lib/theme";
import { restrictionCopy as copy } from "./copy";
import { bannerUntil } from "./model";

/** Lab `pbanner`'s dark amber ink; the token set has the soft amber ground only. */
const AMBER_INK = "#7A4E0A";

/** Top of the feed while suspended (lab mBanner): until when, what is blocked, and "details" → the blocked sheet. */
export function SuspensionBanner({ until, onDetails }: { until: string; onDetails: () => void }) {
  const u = bannerUntil(until);
  const text = { ...assistant(14), lineHeight: lh(14, 1.45), color: AMBER_INK };
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onDetails}
      style={{
        marginTop: 2,
        marginHorizontal: 14,
        marginBottom: 10,
        backgroundColor: theme.colors.warningSoft,
        borderRadius: 16,
        paddingVertical: 12,
        paddingHorizontal: 14,
        flexDirection: "row",
        gap: 10,
        alignItems: "flex-start",
      }}
      testID="suspension-banner"
    >
      <Icon name="clock" size={20} color={AMBER_INK} />
      <View style={{ flex: 1 }}>
        <Text style={{ ...text, ...rubik(14) }}>{copy.banner.title(u.day, u.time)}</Text>
        <Text style={text}>{copy.banner.body}</Text>
      </View>
      <Text style={{ ...assistant(14, 700), color: theme.colors.primary, alignSelf: "center" }}>{copy.banner.details}</Text>
    </Pressable>
  );
}

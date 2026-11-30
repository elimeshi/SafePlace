import { Pressable, Text, View } from "react-native";
import type { Gender } from "@safeplace/visibility-policy";
import { ActionButton, BottomSheet, Button, Icon, assistant, lh, rubik } from "@safeplace/ui";
import { theme } from "@/lib/theme";
import { GlassCard } from "./GlassCard";
import { Pdots } from "./Pdots";
import { RiseIn } from "./WizardScreen";
import { onboardingCopy } from "./copy";
import { defaultsSheetModel } from "./defaultsSheet";

const c = onboardingCopy.defaults;

/**
 * Onboarding step 3 (ADR 0028, personal-lab.html `onbDefaults` / `.onb`): the
 * progress dots and the glass card with the clean message, the quiet
 * "what was set?" link and the unchanged continue button.
 */
export function DefaultsCard({ onWhatWasSet, onContinue }: { onWhatWasSet?: () => void; onContinue?: () => void }) {
  return (
    <>
      <RiseIn index={0} style={{ alignItems: "center", marginBottom: 20.4 }}>
        <Pdots current={3} tone="light" />
      </RiseIn>
      <RiseIn index={1}>
        <GlassCard>
          <View
            style={{
              width: 56,
              height: 56,
              borderRadius: 18,
              backgroundColor: "rgba(255,255,255,0.18)",
              alignItems: "center",
              justifyContent: "center",
              alignSelf: "flex-start",
            }}
          >
            <Icon name="shield-check" size={28} color={theme.colors.white} />
          </View>
          <Text accessibilityRole="header" style={{ ...rubik(24, 700), lineHeight: lh(24, 1.18), color: theme.colors.white, marginVertical: 4 }}>
            {c.title}
          </Text>
          <Text style={{ ...assistant(15), lineHeight: lh(15, 1.5), color: "rgba(255,255,255,0.9)" }}>{c.body}</Text>
          <Pressable accessibilityRole="button" onPress={onWhatWasSet} style={{ alignSelf: "flex-start" }} testID="defaults-what-was-set">
            <Text style={{ ...assistant(15, 600), color: theme.colors.white, textDecorationLine: "underline" }}>{c.whatWasSet}</Text>
          </Pressable>
          <View style={{ marginTop: 4 }}>
            <Button variant="onGlass" size="onboarding" block onPress={onContinue}>
              {c.continue}
            </Button>
          </View>
        </GlassCard>
      </RiseIn>
    </>
  );
}

/** The read-only "what was set?" sheet (lab `onbDefaultsSheet`): four groups and their levels, footer, close. */
export function DefaultsSheet({ gender, onClose }: { gender: Gender; onClose?: () => void }) {
  const m = defaultsSheetModel(gender);
  return (
    <BottomSheet title={c.sheetTitle} onDismiss={onClose} testID="defaults-sheet">
      {m.rows.map((row, i) => (
        <View
          key={row.group}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 12,
            paddingVertical: 12,
            paddingHorizontal: 20,
            ...(i > 0 ? { borderTopWidth: 1, borderTopColor: theme.colors.ink100 } : null),
          }}
        >
          <Text style={{ ...rubik(15), color: theme.colors.ink900, flex: 1 }}>{row.label}</Text>
          <Text style={{ ...assistant(13.5, 600), color: theme.colors.ink500 }}>{row.level}</Text>
        </View>
      ))}
      <Text style={{ ...assistant(13.5), lineHeight: lh(13.5, 1.5), color: theme.colors.ink500, paddingTop: 12, paddingHorizontal: 20, paddingBottom: 10 }}>
        {m.footer}
      </Text>
      <ActionButton label={c.close} onPress={onClose} style={{ marginTop: 4, marginHorizontal: 20 }} testID="defaults-sheet-close" />
    </BottomSheet>
  );
}

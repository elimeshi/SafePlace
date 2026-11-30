import { useState } from "react";
import { View } from "react-native";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import type { Gender } from "@safeplace/visibility-policy";
import { WizardScreen } from "@/screens/onboarding/WizardScreen";
import { DefaultsCard, DefaultsSheet } from "@/screens/onboarding/DefaultsStep";

/**
 * Step 3 — "Your defaults" (ADR 0028, phase-5a decision 16; departs from
 * master spec §6.2.3, noted against legal #3). A clean message that
 * recommended content-filter defaults were saved, with a quiet "what was set?"
 * link to a read-only sheet of the four groups and their levels. The levels
 * come from resolveDefaultFilterSettings (invariant #2), keyed by the gender
 * chosen in Step 2; the screen, the rows and the mechanism are the same for
 * both genders (invariants #3, #4). Editing lives in Settings → Content filter.
 */
export default function Defaults() {
  const router = useRouter();
  const [sheetOpen, setSheetOpen] = useState(false);
  const { gender: genderParam, email } = useLocalSearchParams<{ gender: string; email: string }>();

  // Only reachable from Step 2 with a valid gender; guard a stray deep link.
  if (genderParam !== "male" && genderParam !== "female") {
    return <Redirect href="/welcome" />;
  }
  const gender: Gender = genderParam;

  return (
    <View style={{ flex: 1 }}>
      <WizardScreen variant="fullbleed">
        <DefaultsCard
          onWhatWasSet={() => setSheetOpen(true)}
          onContinue={() => router.push({ pathname: "/verify", params: { email: email ?? "" } })}
        />
      </WizardScreen>
      {sheetOpen ? <DefaultsSheet gender={gender} onClose={() => setSheetOpen(false)} /> : null}
    </View>
  );
}

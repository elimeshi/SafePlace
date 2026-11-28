import { ScrollView, View } from "react-native";
import { signOut } from "@safeplace/api-client";
import { supabase } from "@/lib/supabase";
import { theme } from "@/lib/theme";
import { StatusBand } from "@/screens/feed/shell";
import { restrictionCopy as copy } from "./copy";
import { useRestriction } from "./context";
import { appealArea, detailRows } from "./model";
import { UpheldNote } from "./BlockedSheet";
import { AppealForm, DetailRows, StatusHeader, TextLink } from "./parts";
import { useAppeal } from "./useAppeal";

/**
 * The banned screen (lab mBanned; plan §2 fork 16): replaces the whole app
 * after sign-in. Details, the appeal form (the one write a ban leaves open),
 * the appeal-received state, and sign out.
 */
export function BannedScreen() {
  const { restriction } = useRestriction();
  const a = useAppeal(restriction);
  const area = appealArea(restriction, a.sent);
  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }} testID="banned-screen">
      <StatusBand />
      <ScrollView style={{ flex: 1, backgroundColor: "#FFFFFF" }} keyboardShouldPersistTaps="handled">
        <StatusHeader icon="ban" tone="danger" title={copy.banned.title} message={copy.banned.message} padding={{ top: 44, bottom: 10 }} />
        <DetailRows rows={detailRows(restriction)} />
        {area === "form" ? <AppealForm {...a.form} buttonMarginTop={6} /> : null}
        {/* NOT-IN-LAB layout: the sheet's "received" header under the details. */}
        {area === "received" ? (
          <StatusHeader icon="check" tone="success" title={copy.appealSent.title} message={copy.appealSent.message} padding={{ top: 16, bottom: 0 }} />
        ) : null}
        {area === "upheld" ? <UpheldNote /> : null}
        <TextLink label={copy.banned.signOut} onPress={() => void signOut(supabase)} />
      </ScrollView>
    </View>
  );
}

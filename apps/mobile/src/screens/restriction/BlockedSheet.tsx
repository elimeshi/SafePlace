import { Text } from "react-native";
import type { AccountRestriction } from "@safeplace/api-client";
import { ActionButton, BottomSheet, rubik } from "@safeplace/ui";
import { theme } from "@/lib/theme";
import { restrictionCopy as copy } from "./copy";
import { appealArea, detailRows } from "./model";
import { AppealForm, DetailRows, StatusHeader } from "./parts";
import { useAppeal } from "./useAppeal";

/**
 * The blocked sheet (lab mBlockedSheet / mAppealSent): why the account is
 * limited, until when, what still works, and the appeal form. Opened from the
 * banner, from post / comment / "+", or when a write fails on enforcement.
 */
export function BlockedSheet({
  restriction,
  onClose,
  initialDraft = "",
}: {
  restriction: AccountRestriction;
  onClose: () => void;
  initialDraft?: string;
}) {
  const a = useAppeal(restriction, initialDraft);
  const area = appealArea(restriction, a.sent);

  // Appeal received (Eli, 2026-11-30): the "received" header on top, the penalty details still below.
  if (area === "received") {
    return (
      <BottomSheet onDismiss={onClose} testID="appeal-sent-sheet">
        <StatusHeader icon="check" tone="success" title={copy.appealSent.title} message={copy.appealSent.message} padding={{ top: 22, bottom: 6 }} />
        <DetailRows rows={detailRows(restriction)} />
        <ActionButton label={copy.appealSent.close} onPress={onClose} style={{ marginHorizontal: 20, marginTop: 4 }} />
      </BottomSheet>
    );
  }
  return (
    <BottomSheet onDismiss={onClose} testID="blocked-sheet">
      <Text style={{ ...rubik(19), color: theme.colors.ink900, paddingTop: 6, paddingHorizontal: 20, paddingBottom: 10 }}>{copy.sheet.title}</Text>
      <DetailRows rows={detailRows(restriction)} />
      {area === "form" ? <AppealForm {...a.form} buttonMarginTop={4} /> : null}
      {area === "upheld" ? <UpheldNote /> : null}
    </BottomSheet>
  );
}

export function UpheldNote() {
  return <Text style={{ ...rubik(15), color: theme.colors.ink700, paddingHorizontal: 20, paddingTop: 8 }}>{copy.appealUpheld}</Text>;
}


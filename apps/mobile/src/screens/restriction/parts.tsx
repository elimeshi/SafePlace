import { Pressable, Text, View } from "react-native";
import { PENALTY_APPEAL_MAX_CHARS } from "@safeplace/api-client";
import { ActionButton, FlowTextInput, Icon, assistant, lh, rubik, type IconName } from "@safeplace/ui";
import { theme } from "@/lib/theme";
import { restrictionCopy as copy } from "./copy";

/** Lab `.empty` with a tinted disc (banned: red ban; appeal received: green check). */
export function StatusHeader({
  icon,
  tone,
  title,
  message,
  padding,
}: {
  icon: IconName;
  tone: "danger" | "success";
  title: string;
  message: string;
  padding: { top: number; bottom: number };
}) {
  const fg = tone === "danger" ? theme.colors.danger : theme.colors.success;
  const bg = tone === "danger" ? theme.colors.dangerSoft : theme.colors.successSoft;
  return (
    <View style={{ alignItems: "center", gap: 10, paddingTop: padding.top, paddingBottom: padding.bottom, paddingHorizontal: 30 }}>
      <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: bg, alignItems: "center", justifyContent: "center" }}>
        <Icon name={icon} size={28} color={fg} />
      </View>
      <Text style={{ ...rubik(19), color: theme.colors.ink900, marginTop: 6, textAlign: "center" }}>{title}</Text>
      <Text style={{ ...assistant(15), lineHeight: lh(15, 1.6), color: theme.colors.ink500, textAlign: "center" }}>{message}</Text>
    </View>
  );
}

/** Lab `detailRows`: a 62px muted label column and the value. */
export function DetailRows({ rows }: { rows: Array<[string, string]> }) {
  const text = { ...assistant(14.5), lineHeight: lh(14.5, 1.45) };
  return (
    <View style={{ paddingTop: 4, paddingHorizontal: 20, paddingBottom: 6, gap: 10 }}>
      {rows.map(([k, v]) => (
        <View key={k} style={{ flexDirection: "row", gap: 10 }}>
          <Text style={{ ...text, ...assistant(14.5, 600), width: 62, color: theme.colors.ink400 }}>{k}</Text>
          <Text style={{ ...text, flex: 1, minWidth: 0, color: theme.colors.ink700 }}>{v}</Text>
        </View>
      ))}
    </View>
  );
}

/** Lab `appealForm`: one text field, 1000 characters, text only (§10 q2), then the submit button. */
export function AppealForm({
  value,
  onChange,
  onSubmit,
  sending,
  failed,
  buttonMarginTop,
}: {
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  sending: boolean;
  failed: boolean;
  buttonMarginTop: number;
}) {
  const disabled = sending || !value.trim();
  return (
    <>
      <View style={{ paddingTop: 4, paddingHorizontal: 20, gap: 8 }}>
        <Text style={{ ...rubik(15), color: theme.colors.ink900 }}>{copy.appeal.label}</Text>
        <FlowTextInput
          multiline
          value={value}
          onChangeText={onChange}
          maxLength={PENALTY_APPEAL_MAX_CHARS}
          placeholder={copy.appeal.placeholder}
          placeholderTextColor={theme.colors.ink400}
          style={{
            ...assistant(14.5),
            lineHeight: lh(14.5, 1.45),
            color: theme.colors.ink900,
            minHeight: 84,
            borderWidth: 1,
            borderColor: theme.colors.border,
            borderRadius: 14,
            paddingVertical: 10,
            paddingHorizontal: 12,
            textAlignVertical: "top",
          }}
          testID="appeal-input"
        />
        {/* The counter sits at the end edge (left in RTL). */}
        <Text style={{ ...assistant(12), color: failed ? theme.colors.danger : theme.colors.ink400, alignSelf: failed ? "auto" : "flex-end" }}>
          {failed ? copy.appeal.failed : `${value.length}/${PENALTY_APPEAL_MAX_CHARS}`}
        </Text>
      </View>
      <ActionButton
        label={copy.appeal.submit}
        onPress={onSubmit}
        disabled={disabled}
        style={{ marginHorizontal: 20, marginTop: buttonMarginTop, opacity: disabled ? 0.5 : 1 }}
        testID="appeal-submit"
      />
    </>
  );
}

/** A plain centred text link (lab sign-out). */
export function TextLink({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={{ padding: 18, alignItems: "center" }}>
      <Text style={{ ...assistant(16, 600), color: theme.colors.ink500 }}>{label}</Text>
    </Pressable>
  );
}

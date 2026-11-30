import { type ReactNode, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { Icon, type IconName } from "../content/Icon";
import { FlowTextInput } from "../foundation/FlowTextInput";
import { arrowNames, useDirection } from "../foundation/direction";
import { ActionButton, type ActionButtonVariant } from "../primitives/ActionButton";
import { BottomSheet } from "../sheets/BottomSheet";
import { theme } from "../theme";
import { isTypedConfirmMatch } from "./confirm";
import { personalCopy, type PersonalCopy } from "./copy";
import {
  resolveConfirmIconTone,
  resolveConfirmSheetStyle,
  resolveStepDotStyle,
  resolveTypedFieldStyle,
  type ConfirmIconTone,
} from "./Confirm.styles";

export interface ConfirmAction {
  label: string;
  variant?: ActionButtonVariant;
  onPress?: () => void;
  disabled?: boolean;
  testID?: string;
}

export interface ConfirmSheetProps {
  title: string;
  /** Step dots (lab `.steps`): `current` is 0-based. */
  steps?: { count: number; current: number };
  icon?: { name: IconName; tone: ConfirmIconTone };
  /** The "from → to" line (lab `.change`). */
  change?: { from: string; to: string };
  /** Centred body; a node may nest a bold <Text>. */
  body?: ReactNode;
  /** Between the body and the actions (the typed field). */
  children?: ReactNode;
  actions: readonly ConfirmAction[];
  /** Quiet text link under the actions (lab `.back-link`). */
  link?: { label: string; onPress?: () => void };
  onDismiss?: () => void;
  testID?: string;
}

/**
 * The centred confirm sheet of personal-lab.html: the double confirm, block,
 * unblock and sign-out all use it. No motion of its own (BottomSheet is static),
 * so nothing to gate on reduced motion.
 */
export function ConfirmSheet({ title, steps, icon, change, body, children, actions, link, onDismiss, testID }: ConfirmSheetProps) {
  const s = resolveConfirmSheetStyle({ hasLead: Boolean(steps || icon) });
  const dir = useDirection();
  const tone = icon ? resolveConfirmIconTone(icon.tone) : null;
  return (
    <BottomSheet onDismiss={onDismiss} testID={testID ?? "confirm-sheet"}>
      {steps ? (
        <View style={s.steps}>
          {Array.from({ length: steps.count }, (_, i) => (
            <View key={i} style={resolveStepDotStyle(i === steps.current)} />
          ))}
        </View>
      ) : null}
      {/* With no step dots above, the lab icon's 4px top margin collapses into the grab's 10px (CSS); RN adds them. */}
      {icon && tone ? (
        <View style={[s.icon, !steps && { marginTop: 0 }, { backgroundColor: tone.background }]}>
          <Icon name={icon.name} size={24} color={tone.color} />
        </View>
      ) : null}
      <Text style={s.title} accessibilityRole="header">
        {title}
      </Text>
      {change ? (
        <View style={s.change}>
          <Text style={[s.changeText, s.changeFrom]}>{change.from}</Text>
          <Icon name={arrowNames(dir).forward} size={16} color={theme.colors.ink400} />
          <Text style={s.changeText}>{change.to}</Text>
        </View>
      ) : null}
      {body ? <Text style={s.body}>{body}</Text> : null}
      {children}
      {actions.map((a, i) => (
        <ActionButton
          key={a.label}
          label={a.label}
          variant={a.variant}
          onPress={a.onPress}
          disabled={a.disabled}
          style={[s.action, i > 0 ? { marginTop: s.actionGap } : null]}
          testID={a.testID}
        />
      ))}
      {link ? (
        <Pressable accessibilityRole="button" onPress={link.onPress}>
          <Text style={s.backLink}>{link.label}</Text>
        </Pressable>
      ) : null}
    </BottomSheet>
  );
}

export interface TypedConfirmFieldProps {
  value: string;
  onChangeText: (text: string) => void;
  /** The word to type; shown as the placeholder. */
  word?: string;
  accessibilityLabel?: string;
}

/** Lab `.tfield`: the centred field of step 2, ringed while focused or filled. */
export function TypedConfirmField({ value, onChangeText, word = personalCopy.confirm.word, accessibilityLabel }: TypedConfirmFieldProps) {
  const [focused, setFocused] = useState(false);
  const s = resolveTypedFieldStyle(focused || value.length > 0);
  return (
    <FlowTextInput
      value={value}
      onChangeText={onChangeText}
      placeholder={word}
      placeholderTextColor={s.placeholderColor}
      accessibilityLabel={accessibilityLabel ?? word}
      autoCapitalize="none"
      autoCorrect={false}
      spellCheck={false}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={s.field}
      testID="typed-confirm-field"
    />
  );
}

export interface DangerConfirmSheetProps {
  step: 1 | 2;
  /** e.g. "נשים · מוסתר" → "נשים · חלקי" (built by the screen's dangerous.ts). */
  from: string;
  to: string;
  /** Step 1 body: what changes, effective now, changeable anytime. */
  body: string;
  typed: string;
  onTypedChange: (text: string) => void;
  /** Step 1 "ביטול", and the scrim on either step: nothing changes. */
  onCancel: () => void;
  onContinue: () => void;
  /** Step 2: fires only on an exact match of the word. */
  onConfirm: () => void;
  /** Step 2 "חזרה": nothing changes. */
  onBack: () => void;
  copy?: Partial<PersonalCopy["confirm"]>;
}

/**
 * The double confirm for every content-filter change (06 §4, invariant #7,
 * phase-5a decisions 4–5). Step 1 warns with Cancel as the prominent button;
 * step 2 enables "אישור השינוי" only when the user typed the word exactly.
 */
export function DangerConfirmSheet({
  step,
  from,
  to,
  body,
  typed,
  onTypedChange,
  onCancel,
  onContinue,
  onConfirm,
  onBack,
  copy,
}: DangerConfirmSheetProps) {
  const c = { ...personalCopy.confirm, ...copy };
  const strong = resolveConfirmSheetStyle({ hasLead: true }).bodyStrong;
  const change = { from, to };
  const steps = { count: 2, current: step - 1 };
  if (step === 1) {
    return (
      <ConfirmSheet
        steps={steps}
        icon={{ name: "alert-triangle", tone: "warning" }}
        title={c.title}
        change={change}
        body={body}
        actions={[
          { label: c.cancel, onPress: onCancel, testID: "confirm-cancel" },
          { label: c.continue, variant: "secondary", onPress: onContinue, testID: "confirm-continue" },
        ]}
        onDismiss={onCancel}
        testID="danger-confirm-1"
      />
    );
  }
  const matched = isTypedConfirmMatch(typed, c.word);
  return (
    <ConfirmSheet
      steps={steps}
      title={c.finalTitle}
      change={change}
      body={
        <>
          {c.typePrompt} <Text style={strong}>{c.word}</Text>
        </>
      }
      actions={[{ label: c.confirm, onPress: () => matched && onConfirm(), disabled: !matched, testID: "confirm-submit" }]}
      link={{ label: c.back, onPress: onBack }}
      onDismiss={onCancel}
      testID="danger-confirm-2"
    >
      <TypedConfirmField value={typed} onChangeText={onTypedChange} word={c.word} accessibilityLabel={`${c.typePrompt} ${c.word}`} />
    </ConfirmSheet>
  );
}

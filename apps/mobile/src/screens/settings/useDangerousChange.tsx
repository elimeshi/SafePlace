import { useCallback, useRef, useState, type ReactNode } from "react";
import { KeyboardAvoidingView, Platform, StyleSheet } from "react-native";
import { DangerConfirmSheet, Toast } from "@safeplace/ui";
import { IDLE, buildWarning, flowStep, type FilterChange, type FlowEvent, type FlowState } from "./dangerous";
import { filterCopy } from "./filterCopy";

const TOAST_MS = 3000;

export interface DangerousChangeOptions {
  /** The one write for a confirmed change. */
  write: (change: FilterChange) => Promise<void>;
  /** After the write succeeded: show the new value. */
  onWritten?: (change: FilterChange) => void;
  /** Toast distance from the bottom of the screen root (lab filterDone: 28). */
  toastBottom?: number;
}

/**
 * Runs the double confirm for one change (plan §3.4): step 1 warning → step 2
 * typed "מאשר" → `write` exactly once → toast "ההגדרה עודכנה". Cancel, back
 * and the scrim write nothing. The caller places `sheet` (inline, or in a
 * Modal host over a tab bar) and `toast`.
 */
export function useDangerousChange({ write, onWritten, toastBottom = 28 }: DangerousChangeOptions): {
  request: (change: FilterChange) => void;
  /** Same as the sheet's cancel (for a host's hardware-back dismiss). */
  cancel: () => void;
  sheet: ReactNode;
  toast: ReactNode;
} {
  const [state, setState] = useState<FlowState>(IDLE);
  const [toast, setToast] = useState<{ text: string; ok: boolean } | null>(null);
  const current = useRef(state);
  const latest = useRef({ write, onWritten });
  latest.current = { write, onWritten };

  const send = useCallback((event: FlowEvent) => {
    const r = flowStep(current.current, event);
    current.current = r.state;
    setState(r.state);
    const change = r.write;
    if (!change) return;
    latest.current
      .write(change)
      .then(
        () => {
          latest.current.onWritten?.(change);
          setToast({ text: filterCopy.updated, ok: true });
        },
        () => setToast({ text: filterCopy.saveFailed, ok: false })
      )
      .finally(() => send({ type: "settled" }));
  }, []);

  const request = useCallback((change: FilterChange) => send({ type: "open", change }), [send]);
  const cancel = useCallback(() => send({ type: "cancel" }), [send]);
  const hideToast = useCallback(() => setToast(null), []);

  let sheet: ReactNode = null;
  if (state.step === 1 || state.step === 2) {
    const w = buildWarning(state.change);
    sheet = (
      // Step 2's typed field sits at the bottom: keep it above the iOS keyboard (Android resizes the window).
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={StyleSheet.absoluteFill} pointerEvents="box-none">
        <DangerConfirmSheet
          step={state.step}
          from={w.from}
          to={w.to}
          body={w.body}
          typed={state.step === 2 ? state.typed : ""}
          onTypedChange={(text) => send({ type: "type", text })}
          onCancel={cancel}
          onContinue={() => send({ type: "continue" })}
          onConfirm={() => send({ type: "confirm" })}
          onBack={() => send({ type: "back" })}
        />
      </KeyboardAvoidingView>
    );
  }

  return {
    request,
    cancel,
    sheet,
    toast: toast ? (
      <Toast
        message={toast.text}
        icon={toast.ok ? "check" : "alert-triangle"}
        bottom={toastBottom}
        durationMs={TOAST_MS}
        onHide={hideToast}
      />
    ) : null,
  };
}

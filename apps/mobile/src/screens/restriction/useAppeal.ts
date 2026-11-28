import { useState } from "react";
import type { AccountRestriction } from "@safeplace/api-client";
import { useRestriction } from "./context";

/** The appeal form's state: draft, sending, failed, and "sent in this session" until the refresh says pending. */
export function useAppeal(restriction: AccountRestriction, initialDraft = "") {
  const { appeal, refresh } = useRestriction();
  const [value, onChange] = useState(initialDraft);
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  const [sent, setSent] = useState(false);

  const onSubmit = () => {
    const id = restriction.actionId;
    if (!id || sending || !value.trim()) return;
    setSending(true);
    setFailed(false);
    appeal(id, value).then(
      () => {
        setSent(true);
        void refresh();
      },
      () => {
        setSending(false);
        setFailed(true);
      }
    );
  };

  return { sent, form: { value, onChange, onSubmit, sending, failed } };
}

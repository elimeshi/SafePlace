import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useSession } from "../../auth/SessionContext";
import { Button } from "../../components/Button";
import { Check } from "../../components/Field";
import { Icon } from "../../components/Icon";
import { Shell } from "../../components/Shell";
import { reviewCopy } from "../../copy/review";
import { useReview } from "./context";

const c = reviewCopy.enter;

/** Lab `aEnterReview`: an admin confirms the media-area warning, per session and audit-logged (fork 1). */
export function EnterReview() {
  const { api } = useReview();
  const { refresh } = useSession();
  const navigate = useNavigate();
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const enter = async () => {
    setBusy(true);
    setFailed(false);
    try {
      await api.enter();
      // The session's review_entered flag opens the /review guard.
      await refresh();
      navigate("/review");
    } catch {
      setFailed(true);
      setBusy(false);
    }
  };

  return (
    <Shell area="admin" title={c.title} topRight="">
      <div className="c-empty">
        <div className="c-dialog" style={{ boxShadow: "var(--shadow-soft)" }}>
          <h2>
            <span className="ic amb">
              <Icon name="alert" />
            </span>
            {c.title}
          </h2>
          <p>{c.body}</p>
          <Check checked={ack} onChange={setAck}>
            {c.ack}
          </Check>
          {failed && (
            <span className="c-hint" role="alert" style={{ color: "var(--c-danger)" }}>
              {reviewCopy.task.actionFailed}
            </span>
          )}
          <div className="foot">
            <Button variant="ghost" onClick={() => navigate("/admin")}>
              {c.back}
            </Button>
            <Button variant="pri" icon="alert" disabled={!ack || busy} onClick={() => void enter()}>
              {c.confirm}
            </Button>
          </div>
        </div>
      </div>
    </Shell>
  );
}

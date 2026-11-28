import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { slaState } from "@safeplace/visibility-policy";
import type { QueueRow, ReviewLane } from "../../api/review";
import { Button } from "../../components/Button";
import { Empty, Skeleton } from "../../components/Empty";
import { Check } from "../../components/Field";
import { Icon } from "../../components/Icon";
import { SlaPill } from "../../components/Pill";
import { Table } from "../../components/Table";
import { Tabs } from "../../components/Tabs";
import { reviewCopy as c } from "../../copy/review";
import { clock, ContextLabel, dueText, LanePill, ReviewShell, span, useNow, useReview } from "./context";

/** At risk at 75% of the window (plan §3.6). */
export const AT_RISK = 0.75;
/** The list "updates itself" (lab rQueueEmpty copy). */
const POLL_MS = 30_000;

type LaneTab = "all" | ReviewLane;

/** Urgent first, then by SLA deadline (plan §3.6). */
const order = (a: QueueRow, b: QueueRow) =>
  (a.lane === "urgent" ? 0 : 1) - (b.lane === "urgent" ? 0 : 1) || Date.parse(a.sla_due_at) - Date.parse(b.sla_due_at);

/** Lab `rQueue`, `rQueueEmpty`, `rLoading`, `rAsAdmin`. No text, no thumbnails (fork 13). */
export function QueuePage() {
  const { api, setCount } = useReview();
  const navigate = useNavigate();
  const now = useNow();
  const [rows, setRows] = useState<QueueRow[] | null | "error">(null);
  const [lane, setLane] = useState<LaneTab>("all");
  const [showStuck, setShowStuck] = useState(true);

  const load = useCallback(
    () =>
      api.list(null, true).then(
        (r) => {
          setRows([...r].sort(order));
          setCount(r.length);
        },
        // A failed poll keeps the list on screen; only a failed first load shows the error.
        () => setRows((prev) => (Array.isArray(prev) ? prev : "error"))
      ),
    [api, setCount]
  );
  useEffect(() => {
    void load();
    const t = setInterval(load, POLL_MS);
    return () => clearInterval(t);
  }, [load]);

  const open = (id: string) => navigate(`/review/task/${id}`);

  if (rows === "error") {
    return (
      <ReviewShell ownCount nav="tasks" title={c.queueTitle} topRight="">
        <Empty icon="wifi" tone="dng" title={c.queueError.heading} body={c.queueError.body}>
          <Button variant="pri" icon="refresh" onClick={() => void load()}>
            {c.error.retry}
          </Button>
        </Empty>
      </ReviewShell>
    );
  }

  const count = (l: LaneTab) => rows?.filter((r) => l === "all" || r.lane === l).length;
  const tabs = (["all", "urgent", "images"] as const).map((key) => ({
    key,
    label: c.lanes[key],
    count: rows ? count(key) : "·",
    hot: key === "urgent" && !!count(key),
  }));

  if (!rows) {
    return (
      <ReviewShell ownCount nav="tasks" title={c.queueTitle} topRight="">
        <Tabs items={tabs} value={lane} onChange={setLane} />
        <div className="c-tablecard" style={{ padding: 20, display: "flex", flexDirection: "column", gap: 18 }}>
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} style={{ display: "flex", gap: 24, alignItems: "center" }}>
              <Skeleton width={64} height={22} radius={999} />
              <Skeleton width={180} />
              <Skeleton width={150} />
              <Skeleton width={30} />
              <Skeleton width={110} />
              <Skeleton width={120} />
            </div>
          ))}
        </div>
      </ReviewShell>
    );
  }

  if (rows.length === 0) {
    return (
      <ReviewShell ownCount nav="tasks" title={c.queueTitle} topRight="">
        <Tabs items={tabs} value={lane} onChange={setLane} />
        <Empty icon="check" tone="ok" title={c.empty.heading} body={c.empty.body} />
      </ReviewShell>
    );
  }

  const stuck = rows.filter((r) => r.stuck).length;
  const mine = rows.find((r) => r.claimed_by_me && r.claimed_until && Date.parse(r.claimed_until) > now);
  const shown = rows.filter((r) => (lane === "all" || r.lane === lane) && (showStuck || !r.stuck));

  return (
    <ReviewShell ownCount nav="tasks" title={c.queueTitle} topRight={<span className="c-muted">{c.lockNote}</span>}>
      {mine && (
        <div className="c-card" style={{ display: "flex", alignItems: "center", gap: 14, padding: "14px 18px" }}>
          <Icon name="timer" color="#157C8A" />
          <span style={{ flex: 1 }}>
            <b>{c.mine.lead}</b> {c.reason[mine.reason].he} · {c.context[mine.context_kind]}
          </span>
          <span className="c-timer">
            <Icon name="clock" />
            {clock(Date.parse(mine.claimed_until!) - now)}
          </span>
          <Button variant="pri" small onClick={() => open(mine.id)}>
            {c.mine.go}
          </Button>
        </div>
      )}
      <Tabs
        items={tabs}
        value={lane}
        onChange={setLane}
        end={
          <Check checked={showStuck} onChange={setShowStuck}>
            {c.showStuck(stuck)}
          </Check>
        }
      />
      <Table columns={[c.columns.lane, c.columns.reason, c.columns.context, c.columns.media, c.columns.received, c.columns.due, ""]}>
        {shown.map((r) => {
          const state = slaState(new Date(r.created_at), new Date(r.sla_due_at), new Date(now), [], AT_RISK);
          const taken = r.claimed && !r.claimed_by_me;
          return (
            <tr key={r.id} className={r.claimed_by_me ? "mine" : undefined}>
              <td>
                <LanePill lane={r.lane} />
              </td>
              <td>
                <b>{c.reason[r.reason].he}</b>
                {r.report_category && c.category[r.report_category] && <span className="sub">{c.category[r.report_category]}</span>}
                {r.stuck && (
                  <span className="sub" style={{ color: "#B7791F" }}>
                    {c.stuck(r.skip_count)}
                  </span>
                )}
              </td>
              <td>
                <ContextLabel kind={r.context_kind} />
              </td>
              <td className="num">{r.media_count}</td>
              <td>{c.time.ago(span(now - Date.parse(r.created_at)))}</td>
              <td>
                <SlaPill state={state}>{dueText(r.sla_due_at, now)}</SlaPill>
              </td>
              <td style={{ textAlign: "end" }}>
                {taken ? (
                  <span className="c-mute" style={{ fontSize: 13 }}>
                    {c.row.taken}
                  </span>
                ) : (
                  <Button variant={r.claimed_by_me ? "pri" : "sec"} small onClick={() => open(r.id)}>
                    {r.claimed_by_me ? c.row.continue : c.row.claim}
                  </Button>
                )}
              </td>
            </tr>
          );
        })}
      </Table>
    </ReviewShell>
  );
}

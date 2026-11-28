import { useEffect, useState } from "react";
import { CONTENT_GROUPS } from "@safeplace/visibility-policy";
import type { HistoryRow, ReviewApi } from "../../api/review";
import { Button } from "../../components/Button";
import { Empty } from "../../components/Empty";
import { Pill } from "../../components/Pill";
import { Table } from "../../components/Table";
import { APPEAL_STYLE, reviewCopy as c } from "../../copy/review";
import { ReviewShell, useReview } from "./context";

const RANGES = [7, 30] as const;
type Range = (typeof RANGES)[number];
const PAGE = 200;
const DAY = 86_400_000;

/** Every own row since `since`, paging with `p_before` (the RPC caps a page at 200). */
async function historySince(api: ReviewApi, since: number): Promise<HistoryRow[]> {
  const out: HistoryRow[] = [];
  let before: string | null = null;
  for (;;) {
    const page = await api.history(PAGE, before);
    out.push(...page.filter((r) => Date.parse(r.at) >= since));
    const last = page[page.length - 1];
    if (page.length < PAGE || !last || Date.parse(last.at) < since) return out;
    before = last.at;
  }
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Lab times: "היום 11:02", "אתמול 15:48", "12.11 09:40". */
function when(at: string, now: Date): string {
  const d = new Date(at);
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const days = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / DAY);
  if (days === 0) return `${c.time.today} ${hm}`;
  if (days === 1) return `${c.time.yesterday} ${hm}`;
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)} ${hm}`;
}

function summary(r: HistoryRow): string {
  if (r.kind === "skip") return c.history.skipped(r.skip_reason ? c.skipDialog.reasons[r.skip_reason].t : "");
  if (r.prohibited_group) return c.history.prohibited(c.groups[r.prohibited_group].he);
  return r.levels ? CONTENT_GROUPS.map((g) => `${c.groups[g].short} ${r.levels![g]}`).join(" · ") : "";
}

/** Lab `rHistory`: own decisions and skips only (fork 23). */
export function HistoryPage() {
  const { api } = useReview();
  const [range, setRange] = useState<Range>(7);
  const [rows, setRows] = useState<HistoryRow[] | null | "error">(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let on = true;
    setRows(null);
    historySince(api, Date.now() - range * DAY).then(
      (r) => on && setRows(r),
      () => on && setRows("error")
    );
    return () => {
      on = false;
    };
  }, [api, range, attempt]);

  const h = c.history;
  const chips = (
    <span className="c-chips">
      {RANGES.map((d) => (
        <button key={d} type="button" className={`c-chip${range === d ? " on" : ""}`} aria-pressed={range === d} onClick={() => setRange(d)}>
          {h.range[d]}
        </button>
      ))}
    </span>
  );

  let body;
  if (rows === "error") {
    body = (
      <Empty icon="wifi" tone="dng" title={c.queueError.heading} body={c.queueError.body}>
        <Button variant="pri" icon="refresh" onClick={() => setAttempt((n) => n + 1)}>
          {c.error.retry}
        </Button>
      </Empty>
    );
  } else if (rows && rows.length === 0) {
    body = <Empty icon="history" title={h.empty.heading} body={h.empty.body} />;
  } else if (rows) {
    const now = new Date();
    const decisions = rows.filter((r) => r.kind === "decision");
    const tiles: [string, number, string?][] = [
      [h.tiles.decisions, decisions.length, h.inLast(range)],
      [h.tiles.skips, rows.length - decisions.length],
      [h.tiles.prohibited, decisions.filter((r) => r.prohibited_group).length],
      [h.tiles.changed, decisions.filter((r) => r.appeal_state === "changed").length],
    ];
    body = (
      <>
        <div className="c-tiles" style={{ gridTemplateColumns: "repeat(4,1fr)" }}>
          {tiles.map(([label, n, em]) => (
            <div key={label} className="c-tile">
              <span>{label}</span>
              <b>{n}</b>
              {em && <em>{em}</em>}
            </div>
          ))}
        </div>
        <Table columns={[h.columns.at, h.columns.reason, h.columns.context, h.columns.decision, h.columns.state]}>
          {rows.map((r) => {
            const appeal = r.appeal_state === "pending" || r.appeal_state === "changed" ? r.appeal_state : null;
            return (
              <tr key={`${r.kind}-${r.task_id}-${r.at}`}>
                <td>{when(r.at, now)}</td>
                <td>
                  <b>{c.reason[r.reason].he}</b>
                </td>
                <td>{c.context[r.context_kind]}</td>
                <td>{summary(r)}</td>
                <td>
                  {appeal ? (
                    <Pill color={APPEAL_STYLE[appeal].c} bg={APPEAL_STYLE[appeal].bg}>
                      {h.appeal[appeal]}
                    </Pill>
                  ) : (
                    <span className="c-mute">—</span>
                  )}
                </td>
              </tr>
            );
          })}
        </Table>
      </>
    );
  }

  return (
    <ReviewShell nav="history" title={c.historyTitle} topRight={chips}>
      {body}
    </ReviewShell>
  );
}

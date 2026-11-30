import { useCallback, useEffect, useState } from "react";
import { CONTENT_GROUPS } from "@safeplace/visibility-policy";
import type { CaseLane } from "../../api/admin";
import {
  lastDays,
  pct,
  perHour,
  share,
  type ClassificationLogRow,
  type DashClassifier,
  type DashDay,
  type DashDays,
  type DashReviewers,
} from "../../api/dash";
import { Button } from "../../components/Button";
import { Empty } from "../../components/Empty";
import { Icon } from "../../components/Icon";
import { Table } from "../../components/Table";
import { adminCopy as c, dashCopy as d } from "../../copy/admin";
import { reviewCopy } from "../../copy/review";
import { AdminShell, hm, shortId, useAdmin } from "./context";

const LANES: readonly CaseLane[] = ["urgent", "images", "standard", "appeals"];
/** Lab LC (chart) and the SLA bar colours. */
const LANE_COLOR: Record<CaseLane, string> = { urgent: "#C53030", images: "#22C3D6", standard: "#2E3A8C", appeals: "#7C6A9C" };
const SLA_COLOR: Record<CaseLane, string> = { urgent: "#C53030", images: "#157C8A", standard: "#2E3A8C", appeals: "#7C6A9C" };
const num = (n: number) => n.toLocaleString("he-IL");

/** "0.01 שנ׳", "2.4 שנ׳", "48 שנ׳", "12 דק׳", "1 ש׳ 12 דק׳"; "—" for none. */
export function dur(s: number | null): string {
  if (s === null) return "—";
  if (s < 59.5) return d.sec(String(s < 1 ? Number(s.toFixed(2)) : s < 10 ? Number(s.toFixed(1)) : Math.round(s)));
  const m = Math.round(s / 60);
  if (m < 60) return d.min(m);
  return [d.hours(Math.floor(m / 60)), m % 60 ? d.min(m % 60) : ""].filter(Boolean).join(" ");
}

/** The log's "answer" column: copy source, refusal, uncertain, or the groups above 0. */
export function answer(r: ClassificationLogRow): string {
  const a = d.classifier.answer;
  if (r.verdict === "duplicate") return a.copyOf(shortId(r.copy_of ?? ""));
  if (r.verdict === "refused") return a.refused;
  if (r.verdict === "unsupported_media") return a.unsupported;
  const lv = r.levels ?? {};
  if (CONTENT_GROUPS.some((g) => lv[g] === "uncertain")) return a.uncertain;
  const up = CONTENT_GROUPS.filter((g) => Number(lv[g] ?? 0) > 0);
  return up.length ? up.map((g) => `${reviewCopy.groups[g].he} ${lv[g]}`).join(" · ") : a.all0;
}

const short = (id: string) => id.replace(/^claude-/, "");
/** "haiku-5-5", "haiku-5-5 → sonnet-5-5" when escalated, "dedupe" for a copy. */
export const model = (r: ClassificationLogRow) =>
  r.model_id ? [r.model_id, r.escalated_model_id].filter(Boolean).map((m) => short(m!)).join(" → ") : r.provider;

/** "מסונן" when a level is above 0 (some viewers' filters apply), else the lifecycle state. */
export function outcome(r: ClassificationLogRow): string {
  const o = d.classifier.outcome;
  if (r.outcome === "pending_review") return o.review;
  if (r.outcome === "removed") return o.removed;
  if (r.outcome === "unclassified") return "—";
  return CONTENT_GROUPS.some((g) => Number(r.levels?.[g] ?? 0) > 0) ? o.filtered : o.general;
}

/** Load once per range; null while loading, "error" on failure. */
function useLoad<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T | null | "error">(null);
  const run = useCallback(() => {
    setData(null);
    load().then(setData, () => setData("error"));
  }, [load]);
  useEffect(run, [run]);
  return [data, run] as const;
}

function RangeChips({ value, options, onChange }: { value: DashDays; options: readonly DashDays[]; onChange: (v: DashDays) => void }) {
  return (
    <span className="c-chips">
      {options.map((k) => (
        <button key={k} type="button" className={`c-chip${value === k ? " on" : ""}`} aria-pressed={value === k} onClick={() => onChange(k)}>
          {d.range[k]}
        </button>
      ))}
    </span>
  );
}

function Failed({ retry }: { retry: () => void }) {
  return (
    <Empty icon="wifi" tone="dng" title={c.error.heading} body={c.error.body}>
      <Button variant="pri" icon="refresh" onClick={retry}>
        {c.error.retry}
      </Button>
    </Empty>
  );
}

function Tile({ label, value, note, tone }: { label: string; value: string; note?: string | false; tone?: "dng" | "amb" | false }) {
  return (
    <div className={`c-tile${tone ? ` ${tone}` : ""}`}>
      <span>{label}</span>
      <b>{value}</b>
      {note && <em>{note}</em>}
    </div>
  );
}

/** Lab bars(): stacked per day, lanes bottom-up, the oldest day at the inline start. */
function Bars({ days, h = 170 }: { days: DashDay[]; h?: number }) {
  const total = (x: DashDay) => LANES.reduce((a, l) => a + (x.intake[l] ?? 0), 0);
  const max = Math.max(1, ...days.map(total));
  const label = (day: string) => {
    const t = new Date(`${day}T12:00:00Z`);
    return days.length > 7 ? String(t.getUTCDate()) : d.weekdays[t.getUTCDay()];
  };
  return (
    <div style={{ display: "flex", alignItems: "flex-end", gap: days.length > 7 ? 6 : 18, height: h, paddingTop: 8 }}>
      {days.map((x) => (
        <div key={x.day} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}>
          <div
            style={{
              width: "100%",
              maxWidth: 46,
              display: "flex",
              flexDirection: "column-reverse",
              borderRadius: 6,
              overflow: "hidden",
              height: Math.round((total(x) / max) * (h - 26)),
            }}
          >
            {LANES.map((l) => (
              <i key={l} style={{ display: "block", background: LANE_COLOR[l], flex: x.intake[l] ?? 0 }} />
            ))}
          </div>
          <span style={{ fontSize: 12, color: "#8A93B5" }}>{label(x.day)}</span>
        </div>
      ))}
    </div>
  );
}

/** Lab `aDashboard` (fork 18): live queues, then the range's intake, SLA and platform counts. */
export function DashboardPage() {
  const { api } = useAdmin();
  const [range, setRange] = useState<DashDays>(1);
  const [ops, retry] = useLoad(useCallback(() => api.dashOps(), [api]));
  const o = d.ops;

  let body = null;
  if (ops === "error") body = <Failed retry={retry} />;
  else if (ops) {
    const chart = range === 1 ? 7 : range; // one bar is no chart
    const win = lastDays(ops.days, chart);
    const counts = lastDays(ops.days, range);
    const L = ops.lanes;
    const platform = (k: "signups" | "posts" | "reports") => (range === 1 ? o.today[k] : o.range[k](d.range[range]));
    body = (
      <>
        <div className="c-tiles" style={{ gridTemplateColumns: "repeat(6,1fr)" }}>
          <Tile label={o.urgentLate} value={num(L.urgent.late)} note={L.urgent.risk > 0 && o.urgentRisk(L.urgent.risk)} tone={L.urgent.late > 0 && "dng"} />
          <Tile label={o.images} value={num(L.images.open)} note={L.images.open > 0 && o.avgWait(dur(L.images.avg_wait_s))} />
          <Tile label={o.standard} value={num(L.standard.open)} />
          <Tile label={o.appeals} value={num(L.appeals.open)} note={L.appeals.needs_senior > 0 && o.needsSenior(L.appeals.needs_senior)} />
          <Tile label={o.stuck} value={num(ops.stuck)} tone={ops.stuck > 0 && "amb"} />
          <Tile label={o.lag} value={dur(ops.worker_lag_s)} note={o.lagNote} />
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1.4fr 1fr", gap: 18 }}>
          <div className="c-card">
            <h3>
              {o.intake(d.range[chart as DashDays])}
              <span className="sp" />
              <span className="c-legend">
                {LANES.map((l) => (
                  <span key={l}>
                    <i style={{ background: LANE_COLOR[l] }} />
                    {c.lanes[l]}
                  </span>
                ))}
              </span>
            </h3>
            <Bars days={win.days} />
          </div>
          <div className="c-card">
            <h3>{o.sla(d.range[chart as DashDays])}</h3>
            {LANES.map((l) => {
              const r = share(...win.sla[l]);
              return (
                <div key={l} style={{ margin: "12px 0" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13.5, marginBottom: 6 }}>
                    <span>{o.slaRow[l]}</span>
                    <b style={{ fontFamily: "Rubik, sans-serif" }}>{r === null ? "—" : `${Math.floor(r * 100)}%`}</b>
                  </div>
                  <div style={{ height: 8, borderRadius: 4, background: "#E9ECF7" }}>
                    <div style={{ height: 8, borderRadius: 4, width: `${(r ?? 0) * 100}%`, background: SLA_COLOR[l] }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
        <div className="c-tiles" style={{ gridTemplateColumns: "repeat(5,1fr)" }}>
          <Tile label={o.users} value={num(ops.users)} />
          <Tile label={platform("signups")} value={num(counts.signups)} />
          <Tile label={platform("posts")} value={num(counts.posts)} />
          <Tile label={platform("reports")} value={num(counts.reports)} />
          <Tile
            label={o.cost}
            value={ops.cost.usd === 0 && ops.cost.unpriced > 0 ? "—" : `$${ops.cost.usd.toFixed(2)}`}
            note={ops.cost.unpriced > 0 ? o.costUnpriced(num(ops.cost.unpriced)) : o.costNote(num(ops.cost.calls), num(ops.cost.escalations))}
          />
        </div>
      </>
    );
  }
  return (
    <AdminShell nav="dash" title={o.title} topRight={<RangeChips value={range} options={[1, 7, 30]} onChange={setRange} />}>
      {body}
    </AdminShell>
  );
}

/** Lab `aReviewers` (fork 26): passive numbers per reviewer, no sampling. */
export function ReviewersPage() {
  const { api } = useAdmin();
  const [range, setRange] = useState<DashDays>(7);
  const [data, retry] = useLoad<DashReviewers>(useCallback(() => api.dashReviewers(range), [api, range]));
  const r = d.reviewers;
  return (
    <AdminShell nav="reviewers" title={r.title} topRight={<RangeChips value={range} options={[1, 7, 30]} onChange={setRange} />}>
      {data === "error" ? (
        <Failed retry={retry} />
      ) : data && data.rows.length === 0 ? (
        <Empty icon="users" title={r.empty} />
      ) : (
        data && (
          <>
            <Table columns={r.columns}>
              {data.rows.map((x) => {
                const ph = perHour(x.decisions, x.active_hours);
                return (
                  <tr key={x.id}>
                    <td>
                      <b>{x.name ?? shortId(x.id)}</b>
                    </td>
                    {[num(x.active_hours), num(x.decisions), ph === null ? "—" : ph.toFixed(1), num(x.skips), pct(share(x.agree, x.agree_of)), num(x.changed_on_appeal), num(x.prohibited)].map(
                      (v, i) => (
                        <td key={i} className="num">
                          {v}
                        </td>
                      )
                    )}
                  </tr>
                );
              })}
            </Table>
            <div className="c-lock">
              <Icon name="info" />
              <span>
                {r.note}
                <b>{r.modes[data.ai_mode]}</b>.
              </span>
            </div>
          </>
        )
      )}
    </AdminShell>
  );
}

/** Lab `aClassifier`: rates over the range and the newest uploads' log (metadata only, ADR 0011). */
export function ClassifierPage() {
  const { api } = useAdmin();
  const [range, setRange] = useState<DashDays>(7);
  const [stats, retry] = useLoad<DashClassifier>(useCallback(() => api.dashClassifier(range), [api, range]));
  // shortcut: the newest 50 rows, no paging (the lab shows none); classificationLog(before) pages when needed.
  const [log, retryLog] = useLoad<ClassificationLogRow[]>(useCallback(() => api.classificationLog(null, 50), [api]));
  const k = d.classifier;
  const ltr = { direction: "ltr", textAlign: "right" } as const;

  return (
    <AdminShell nav="classifier" title={k.title} topRight={<RangeChips value={range} options={[1, 7]} onChange={setRange} />}>
      {stats === "error" || log === "error" ? (
        <Failed
          retry={() => {
            retry();
            retryLog();
          }}
        />
      ) : (
        stats &&
        log && (
          <>
            <div className="c-tiles" style={{ gridTemplateColumns: "repeat(5,1fr)" }}>
              <Tile label={k.classified} value={num(stats.total)} />
              <Tile label={k.escalated} value={pct(share(stats.escalated, stats.model))} />
              <Tile label={k.human} value={pct(share(stats.human, stats.model))} />
              <Tile label={k.dedupe} value={pct(share(stats.dedupe, stats.total))} />
              <Tile label={k.latency} value={dur(stats.median_latency_s)} />
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1.5fr", gap: 18, flex: 1, minHeight: 0 }}>
              <Table columns={k.groupColumns}>
                {CONTENT_GROUPS.map((g) => {
                  const n = stats.groups[g];
                  const of = n?.n ?? 0;
                  const cells = [n?.l0, n?.l12, n?.uncertain, g === "addictions" ? null : n?.l3];
                  return (
                    <tr key={g}>
                      <td>
                        <b>{reviewCopy.groups[g].he}</b>
                      </td>
                      {cells.map((v, i) => (
                        <td key={i} className="num">
                          {v === null || v === undefined ? "—" : pct(share(v, of))}
                        </td>
                      ))}
                    </tr>
                  );
                })}
                <tr>
                  <td>
                    <b>{k.refusals}</b>
                  </td>
                  <td colSpan={4} className="num">
                    {pct(share(stats.refused, stats.model))}
                  </td>
                </tr>
              </Table>
              {log.length === 0 ? (
                <Empty icon="cpu" title={k.logEmpty} />
              ) : (
                <Table columns={k.logColumns}>
                  {log.map((r) => (
                    <tr key={r.id}>
                      <td className="num">
                        {hm(r.at)}:{String(new Date(r.at).getSeconds()).padStart(2, "0")}
                      </td>
                      <td style={ltr}>{shortId(r.media_item_id)}</td>
                      <td style={ltr}>{model(r)}</td>
                      <td>{answer(r)}</td>
                      <td className="num">{r.verdict === "levels" && r.confidence > 0 ? r.confidence.toFixed(2) : "—"}</td>
                      <td>{outcome(r)}</td>
                      <td className="num">{r.latency_ms === null ? "—" : dur(r.latency_ms / 1000)}</td>
                    </tr>
                  ))}
                </Table>
              )}
            </div>
          </>
        )
      )}
    </AdminShell>
  );
}

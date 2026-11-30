import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { slaState } from "@safeplace/visibility-policy";
import type { CaseKind, CaseRow } from "../../api/admin";
import { Button } from "../../components/Button";
import { Empty, Skeleton } from "../../components/Empty";
import { Icon } from "../../components/Icon";
import { SlaPill } from "../../components/Pill";
import { Table } from "../../components/Table";
import { Tabs } from "../../components/Tabs";
import { adminCopy as c } from "../../copy/admin";
import { reviewCopy } from "../../copy/review";
import { useNow } from "../review/context";
import { AT_RISK } from "../review/QueuePage";
import { AdminShell, caseDue, ChipSelect, KindPill, LanePill, pct, rowLane, useAdmin } from "./context";

const POLL_MS = 30_000;
const TABS = ["all", "urgent", "standard", "appeals", "patterns"] as const;
type Tab = (typeof TABS)[number];
const KINDS = Object.keys(c.kinds) as CaseKind[];
const CATEGORIES = ["contains_women", "harassment", "dangerous_content", "spam", "misinformation", "other", "false_reporting"];

/** Lab "תקציר": where, then the excerpt, the verdict, or the appealed penalty. */
function summary(r: CaseRow): string {
  const target = r.target_kind === "post" && r.audience ? c.postIn[r.audience] : r.target_kind ? c.targets[r.target_kind] : "";
  if (r.kind === "prohibited_media")
    return [target, r.prohibited_group && reviewCopy.groups[r.prohibited_group].he, c.row.level3].filter(Boolean).join(" · ");
  if (r.kind === "abuse_pattern" && r.pattern)
    return c.pattern.summary(r.pattern.reports_filed, r.pattern.window_days, pct(r.pattern.dismissed_ratio));
  if (r.kind === "penalty_appeal")
    return [r.appeal_penalty && c.penalties[r.appeal_penalty], r.rule_key && c.rules[r.rule_key]].filter(Boolean).join(" · ");
  return [target, r.excerpt && c.quote(r.excerpt, r.excerpt.length >= 80)].filter(Boolean).join(" · ");
}

/** Lab `aCases`, `aCasesEmpty`, `aLoading`, `aError`. */
export function CasesPage() {
  const { api, setCount } = useAdmin();
  const navigate = useNavigate();
  const now = useNow();
  const [rows, setRows] = useState<CaseRow[] | null | "error">(null);
  const [tab, setTab] = useState<Tab>("all");
  const [mine, setMine] = useState(false);
  const [openOnly, setOpenOnly] = useState(true);
  const [kind, setKind] = useState<CaseKind | "">("");
  const [category, setCategory] = useState("");

  const load = useCallback(
    () =>
      api.list(openOnly ? "open" : "all").then(
        (r) => {
          setRows(r);
          if (openOnly) setCount(r);
        },
        () => setRows((prev) => (Array.isArray(prev) ? prev : "error"))
      ),
    [api, openOnly, setCount]
  );
  useEffect(() => {
    void load();
    const t = setInterval(load, POLL_MS);
    return () => clearInterval(t);
  }, [load]);

  if (rows === "error") {
    return (
      <AdminShell ownCount nav="cases" title={c.casesTitle}>
        <Empty icon="wifi" tone="dng" title={c.error.heading} body={c.error.body}>
          <Button variant="pri" icon="refresh" onClick={() => void load()}>
            {c.error.retry}
          </Button>
        </Empty>
      </AdminShell>
    );
  }

  const inTab = (r: CaseRow, t: Tab) => t === "all" || rowLane(r) === t;
  const tabs = TABS.map((key) => {
    const n = rows?.filter((r) => inTab(r, key)).length;
    return { key, label: c.tabs[key], count: rows ? n : "·", hot: key === "urgent" && !!n };
  });

  if (!rows) {
    return (
      <AdminShell ownCount nav="cases" title={c.casesTitle}>
        <Tabs items={tabs} value={tab} onChange={setTab} />
        <div className="c-tablecard" style={{ padding: 20, display: "flex", flexDirection: "column", gap: 18 }}>
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} style={{ display: "flex", gap: 24, alignItems: "center" }}>
              <Skeleton width={60} height={22} radius={999} />
              <Skeleton width={90} height={22} radius={999} />
              <Skeleton width={110} />
              <Skeleton width={320} />
              <Skeleton width={110} />
            </div>
          ))}
        </div>
      </AdminShell>
    );
  }

  if (rows.length === 0 && openOnly) {
    return (
      <AdminShell ownCount nav="cases" title={c.casesTitle}>
        <Tabs items={tabs} value={tab} onChange={setTab} />
        <Empty icon="check" tone="ok" title={c.empty.heading} body={c.empty.body} />
      </AdminShell>
    );
  }

  const shown = rows.filter(
    (r) =>
      inTab(r, tab) &&
      (!mine || r.taken_by_me) &&
      (!kind || r.kind === kind) &&
      (!category || r.report_category === category)
  );

  return (
    <AdminShell ownCount nav="cases" title={c.casesTitle}>
      <Tabs items={tabs} value={tab} onChange={setTab} />
      <div className="c-chips">
        <button type="button" className={`c-chip${mine ? " on" : ""}`} aria-pressed={mine} onClick={() => setMine(!mine)}>
          <Icon name="filter" />
          {c.filters.mine}
        </button>
        <button type="button" className={`c-chip${openOnly ? " on" : ""}`} aria-pressed={openOnly} onClick={() => setOpenOnly(!openOnly)}>
          {c.filters.open}
        </button>
        <ChipSelect
          value={kind}
          onChange={setKind}
          options={[["", c.filters.kind(c.filters.all)] as const, ...KINDS.map((k) => [k, c.filters.kind(c.kinds[k])] as const)]}
        />
        <ChipSelect
          value={category}
          onChange={setCategory}
          options={[["", c.filters.category(c.filters.all)] as const, ...CATEGORIES.map((k) => [k, c.filters.category(c.categories[k]!)] as const)]}
        />
      </div>
      <Table columns={[c.columns.lane, c.columns.kind, c.columns.subject, c.columns.summary, c.columns.others, c.columns.due, c.columns.takenBy]}>
        {shown.map((r) => {
          const resolved = r.status === "resolved";
          const sub =
            r.kind === "penalty_appeal"
              ? r.appeal_penalty === "permanent_ban" && c.row.requiresSenior
              : r.report_category && c.categories[r.report_category];
          return (
            <tr
              key={r.id}
              className={r.taken_by_me ? "mine" : undefined}
              tabIndex={0}
              onClick={() => navigate(`/admin/cases/${r.id}`)}
              onKeyDown={(e) => e.key === "Enter" && navigate(`/admin/cases/${r.id}`)}
            >
              <td>
                <LanePill lane={rowLane(r)} />
              </td>
              <td>
                <KindPill kind={r.kind} />
                {sub && <span className="sub">{sub}</span>}
              </td>
              <td>
                <b>{r.subject_name ?? "—"}</b>
              </td>
              <td>
                <span className="trunc">{summary(r)}</span>
              </td>
              <td className="num">{r.sibling_count ? `+${r.sibling_count}` : <span className="c-mute">—</span>}</td>
              <td>
                {resolved ? (
                  <span className="c-mute">{c.row.resolved}</span>
                ) : (
                  <SlaPill state={slaState(new Date(r.created_at), new Date(r.sla_due_at), new Date(now), [], AT_RISK)}>
                    {caseDue(r.sla_due_at, now)}
                  </SlaPill>
                )}
              </td>
              <td>{r.taken_by_me ? <b>{c.row.mine}</b> : r.taken ? (r.taken_by_name ?? c.row.taken) : <span className="c-mute">—</span>}</td>
            </tr>
          );
        })}
      </Table>
    </AdminShell>
  );
}

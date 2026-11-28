import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { AuditRow } from "../../api/admin";
import { Button } from "../../components/Button";
import { Drawer } from "../../components/Dialog";
import { Empty } from "../../components/Empty";
import { Icon } from "../../components/Icon";
import { Table } from "../../components/Table";
import { adminCopy as c } from "../../copy/admin";
import { reviewCopy } from "../../copy/review";
import { useNow } from "../review/context";
import { AdminShell, ChipSelect, dmy, shortId, useAdmin, when } from "./context";

const PAGE = 200;
const DAY = 86_400_000;
const a = c.audit;
type Range = "today" | "week" | "range";

const str = (v: unknown) => (v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v));

/** A lab label where one fits the row (a penalty, a prohibited mark, a settings change), else the code's label. */
function actionLabel(r: AuditRow): string {
  const d = r.detail ?? {};
  if (r.action === "case.decide" && d.resolution === "penalized") return a.actions["case.penalty"]!;
  if (r.action === "review.decide" && str(d.decision).includes("prohibited")) return a.actions["review.prohibited"]!;
  if (r.action.startsWith("settings.")) return a.actions["settings.update"]!;
  return a.actions[r.action] ?? r.action;
}

function detailText(r: AuditRow): string {
  const d = r.detail ?? {};
  if (r.action === "review.reveal") return a.detail.reveal;
  if (r.action === "review.colour") return a.detail.colour;
  if ("old" in d && "new" in d) return `${str(d.old)} → ${str(d.new)}`;
  const skip = r.action === "review.skip" && r.reason && reviewCopy.skipDialog.reasons[r.reason as keyof typeof reviewCopy.skipDialog.reasons];
  if (skip) return skip.t;
  const parts = [typeof d.before_count === "number" && d.before_count > 5 ? a.detail.messages(d.before_count) : null, r.reason ? a.detail.reason : null];
  return parts.filter(Boolean).join(" · ") || "—";
}

/** "תיק 3f2a…", or the bare id for kinds without a label (a setting key, a session). */
const target = (r: AuditRow) => {
  const label = r.target_kind && a.targets[r.target_kind];
  return label ? `${label} ${shortId(r.target_id ?? "")}` : (r.target_id ?? "—");
};
const role = (r: AuditRow) => (r.actor_role ? (a.roles[r.actor_role] ?? r.actor_role) : "");
/** The staff member's name; an id only when the account is gone, "system" for no actor. */
const actor = (r: AuditRow) => r.actor_name ?? (r.actor_id ? shortId(r.actor_id) : a.roles.system);

/** The chip's [from, to) window, local days. */
function windowOf(range: Range, from: string, to: string): { from: string | null; to: string | null } {
  const day = (d: string, plus = 0) => new Date(new Date(`${d}T00:00`).getTime() + plus).toISOString();
  if (range === "today") return { from: new Date(new Date().setHours(0, 0, 0, 0)).toISOString(), to: null };
  if (range === "week") return { from: new Date(Date.now() - 7 * DAY).toISOString(), to: null };
  return { from: from ? day(from) : null, to: to ? day(to, DAY) : null };
}

/** Lab `aAudit` and `aAuditEntry` (fork 23): append-only; the server scopes what each role reads. */
export function AuditPage() {
  const { api, preset } = useAdmin();
  const now = useNow(60_000);
  const [rows, setRows] = useState<AuditRow[] | null | "error">(null);
  const [more, setMore] = useState(false);
  const [prefix, setPrefix] = useState("");
  const [targetInput, setTargetInput] = useState("");
  const [targetId, setTargetId] = useState("");
  const [range, setRange] = useState<Range>("today");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [open, setOpen] = useState<number | null>(preset?.auditEntry ?? null);

  const load = useCallback(
    (beforeId: number | null = null) =>
      api.audit({ actionPrefix: prefix ? `${prefix}.` : null, targetId: targetId || null, beforeId, limit: PAGE, ...windowOf(range, from, to) }).then(
        (r) => {
          setRows((prev) => (beforeId && Array.isArray(prev) ? [...prev, ...r] : r));
          setMore(r.length === PAGE);
        },
        () => setRows((prev) => (Array.isArray(prev) ? prev : "error"))
      ),
    [api, prefix, targetId, range, from, to]
  );
  useEffect(() => void load(), [load]);

  const submitTarget = (e: FormEvent) => {
    e.preventDefault();
    setTargetId(targetInput.trim());
  };

  const shown = Array.isArray(rows) ? rows : [];
  const entry = Array.isArray(rows) ? rows.find((r) => r.id === open) : undefined;

  const chip = (k: Range, label: string) => (
    <button type="button" className={`c-chip${range === k ? " on" : ""}`} aria-pressed={range === k} onClick={() => setRange(k)}>
      {label}
    </button>
  );

  return (
    <AdminShell
      nav="audit"
      title={a.title}
      topRight={entry ? "" : <span className="c-muted">{a.retention}</span>}
      overlay={entry && <Entry r={entry} onClose={() => setOpen(null)} />}
    >
      <div className="c-chips">
        <span className="c-chip">
          <Icon name="user" />
          {a.actor(a.all)}
        </span>
        <ChipSelect
          value={prefix}
          onChange={setPrefix}
          options={[["", a.action(a.all)] as const, ...Object.entries(a.groups).map(([k, v]) => [k, a.action(v)] as const)]}
        />
        {chip("today", a.today)}
        {chip("week", a.week)}
        {chip("range", a.range)}
        {range === "range" && (
          <>
            <input className="c-chip" type="date" aria-label={a.from} value={from} onChange={(e) => setFrom(e.target.value)} />
            <input className="c-chip" type="date" aria-label={a.to} value={to} onChange={(e) => setTo(e.target.value)} />
          </>
        )}
        <form className="c-search" style={{ width: 280, height: 32 }} onSubmit={submitTarget}>
          <Icon name="search" />
          <input type="search" placeholder={a.target} aria-label={a.target} value={targetInput} onChange={(e) => setTargetInput(e.target.value)} />
        </form>
      </div>
      {rows === "error" ? (
        <Empty icon="wifi" tone="dng" title={c.error.heading} body={c.error.body}>
          <Button variant="pri" icon="refresh" onClick={() => void load()}>
            {c.error.retry}
          </Button>
        </Empty>
      ) : rows && shown.length === 0 && !more ? (
        <Empty icon="list" title={a.empty} />
      ) : (
        <Table columns={[a.columns.at, a.columns.actor, a.columns.role, a.columns.action, a.columns.target, a.columns.detail]}>
          {shown.map((r) => (
            <tr
              key={r.id}
              className={r.id === open ? "hl" : undefined}
              tabIndex={0}
              onClick={() => setOpen(r.id)}
              onKeyDown={(e) => e.key === "Enter" && setOpen(r.id)}
            >
              <td className="num">{when(r.at, now, true)}</td>
              <td>
                <b>{actor(r)}</b>
              </td>
              <td>{role(r)}</td>
              <td>{actionLabel(r)}</td>
              <td style={{ direction: "ltr", textAlign: "right" }}>{target(r)}</td>
              <td>{detailText(r)}</td>
            </tr>
          ))}
          {more && Array.isArray(rows) && (
            <tr>
              <td colSpan={6} style={{ textAlign: "center" }}>
                <Button small onClick={() => void load(rows[rows.length - 1]!.id)}>
                  {a.more}
                </Button>
              </td>
            </tr>
          )}
        </Table>
      )}
    </AdminShell>
  );
}

/** Lab aAuditEntry: the drawer with old → new and the reason; other detail as key/value. */
function Entry({ r, onClose }: { r: AuditRow; onClose: () => void }) {
  const d = r.detail ?? {};
  const diff = "old" in d && "new" in d;
  const rest = Object.entries(d).filter(([k]) => !["old", "new", "key"].includes(k));
  const at = new Date(r.at);
  const time = `${dmy(r.at)} ${[at.getHours(), at.getMinutes(), at.getSeconds()].map((n) => String(n).padStart(2, "0")).join(":")}`;
  return (
    <>
      <div className="c-scrim" style={{ background: "rgba(16,26,58,.18)" }} onClick={onClose} />
      <Drawer
        title={
          <>
            <Icon name={diff ? "sliders" : "list"} />
            {actionLabel(r)}
          </>
        }
        closeLabel={a.entry.close}
        onClose={onClose}
      >
        <dl className="c-kv">
          <dt>{a.entry.at}</dt>
          <dd>{time}</dd>
          <dt>{a.entry.actor}</dt>
          <dd>
            {actor(r)} · {role(r)}
          </dd>
          {"key" in d ? (
            <>
              <dt>{a.entry.setting}</dt>
              <dd style={{ direction: "ltr", textAlign: "right" }}>{str(d.key)}</dd>
            </>
          ) : (
            <>
              <dt>{a.entry.target}</dt>
              <dd style={{ direction: "ltr", textAlign: "right" }}>{target(r)}</dd>
            </>
          )}
          {rest.map(([k, v]) => (
            <div key={k} style={{ display: "contents" }}>
              <dt dir="ltr">{k}</dt>
              <dd style={{ direction: "ltr", textAlign: "right", overflowWrap: "anywhere" }}>{str(v)}</dd>
            </div>
          ))}
        </dl>
        {diff && (
          <div className="c-card" style={{ background: "#F3F5FC", boxShadow: "none" }}>
            <div className="c-diff">
              <s>{str(d.old)}</s>
              <Icon name="chevl" />
              <b>{str(d.new)}</b>
            </div>
          </div>
        )}
        {r.reason && (
          <div>
            <b style={{ fontSize: 13.5, color: "#5A6488" }}>{a.entry.reason}</b>
            <p className="c-quote" style={{ margin: "6px 0 0" }}>
              {r.reason}
            </p>
          </div>
        )}
      </Drawer>
    </>
  );
}

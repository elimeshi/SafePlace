import { useCallback, useEffect, useState, type ReactNode } from "react";
import { SettingsError, type ConfigSnapshot, type SettingsErrorCode, type SlaPause } from "../../api/settings";
import { Button } from "../../components/Button";
import { Dialog } from "../../components/Dialog";
import { Empty } from "../../components/Empty";
import { Field, Radio } from "../../components/Field";
import { Icon } from "../../components/Icon";
import { Table } from "../../components/Table";
import { Tabs } from "../../components/Tabs";
import { adminCopy, settingsCopy as s } from "../../copy/admin";
import { useNow } from "../review/context";
import { AdminShell, dmyhm, when } from "./context";
import { useSettings } from "./SettingsContext";

type Tab = keyof typeof s.tabs;
const BAND = ["low_max", "high_min"] as const;
/**
 * Rows per tab; "band" is the two thresholds on one slider (lab aSettings).
 * The abuse keys come from the abuse-pattern migration (20261201100000); a row
 * shows only when its key exists, and any other abuse_* key is listed after.
 */
const ROWS: Record<Tab, readonly string[]> = {
  pipeline: ["band", "model_id", "escalation_model_id", "ai_answer_mode", "batch_size"],
  review: ["claim_minutes", "case_lock_minutes"],
  sla: ["sla_urgent_minutes", "sla_images_minutes", "sla_standard_minutes", "sla_appeals_minutes", "sla_at_risk_ratio"],
  ladder: ["strike_days", "ladder"],
  abuse: ["abuse_window_days", "abuse_reports_filed_min", "abuse_dismissed_ratio_min", "abuse_decided_min", "abuse_message_requests_min"],
  retention: ["removed_media_hold_days", "audit_retention_days"],
};
const tabOf = (key: string): Tab =>
  key.startsWith("abuse_") ? "abuse" : ((Object.keys(ROWS) as Tab[]).find((t) => ROWS[t].includes(key)) ?? "pipeline");
const DECIMALS: Record<string, number> = { low_max: 3, high_min: 3, sla_at_risk_ratio: 2, abuse_dismissed_ratio_min: 2 };
/** Integer keys where empty means off (null). */
const NULLABLE = new Set(["abuse_message_requests_min"]);
const LADDER_STEPS = ["warning", "suspension_24h", "suspension_7d", "permanent_ban"] as const;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** A value as the screen shows it: "0.750", "עיוור + משוב", "אזהרה · 7 ימים", "כבוי". */
function show(key: string, v: unknown): string {
  if (v === null || v === undefined || v === "") return s.off;
  if (key === "ai_answer_mode") return s.modes[v as keyof typeof s.modes] ?? String(v);
  if (key === "ladder" && Array.isArray(v)) return v.map((p: string) => adminCopy.ladderShort[p as keyof typeof adminCopy.ladderShort] ?? p).join(" · ");
  if (typeof v === "number" && key in DECIMALS) return v.toFixed(DECIMALS[key]);
  return typeof v === "object" ? JSON.stringify(v) : String(v);
}
const label = (key: string) => s.keys[key]?.[0] ?? key;

/**
 * Lab `aSettings` and `aSettingConfirm` (fork 24): senior admins edit, admins
 * read. Every save asks for a reason and is audit-logged old → new; region blur
 * is shown locked. Settings apply to new work only.
 */
export function SettingsPage() {
  const { api, preset } = useSettings();
  const now = useNow(60_000);
  const [tab, setTab] = useState<Tab>("pipeline");
  const [cfg, setCfg] = useState<ConfigSnapshot | null | "error">(null);
  const [draft, setDraft] = useState<Record<string, unknown>>(preset?.draft ?? {});
  const [confirming, setConfirming] = useState(preset?.reason !== undefined);

  const load = useCallback(() => api.config().then(setCfg, () => setCfg((c) => (c && c !== "error" ? c : "error"))), [api]);
  useEffect(() => void load(), [load]);

  if (cfg === "error" || cfg === null) {
    return (
      <AdminShell nav="settings" title={s.title} topRight={null}>
        {cfg === "error" && (
          <Empty icon="wifi" tone="dng" title={adminCopy.error.heading} body={adminCopy.error.body}>
            <Button variant="pri" icon="refresh" onClick={() => void load()}>
              {adminCopy.error.retry}
            </Button>
          </Empty>
        )}
      </AdminShell>
    );
  }

  const snap: ConfigSnapshot = cfg;
  const edit = cfg.can_edit;
  const value = (k: string) => (k in draft ? draft[k] : cfg.values[k]);
  const put = (k: string, v: unknown) => setDraft((d) => ({ ...d, [k]: v }));
  const pending = Object.keys(draft).filter((k) => !same(draft[k], cfg.values[k]));
  const changed = (...keys: string[]) => {
    const c = keys.map((k) => cfg.changes[k]).filter(Boolean).sort((a, b) => b!.at.localeCompare(a!.at))[0];
    return c ? s.changed(when(c.at, now).split(" ")[0]!, c.by_name ?? "") : "";
  };
  const num = (k: string, width = 120, step: number | "any" = 1) => (
    <input
      className="c-input"
      type="number"
      step={step}
      style={{ width }}
      aria-label={label(k)}
      disabled={!edit}
      placeholder={NULLABLE.has(k) ? s.off : undefined}
      value={String(value(k) ?? "")}
      onChange={(e) => put(k, e.target.value === "" ? (NULLABLE.has(k) ? null : "") : Number(e.target.value))}
    />
  );

  function control(k: string): ReactNode {
    switch (k) {
      case "band":
        return <Band low={Number(value("low_max"))} high={Number(value("high_min"))} disabled={!edit} onChange={put} />;
      case "model_id":
      case "escalation_model_id":
        return (
          <input
            className="c-input"
            dir="ltr"
            style={{ textAlign: "right" }}
            aria-label={label(k)}
            disabled={!edit}
            value={String(value(k) ?? "")}
            onChange={(e) => put(k, k === "escalation_model_id" && e.target.value.trim() === "" ? null : e.target.value)}
          />
        );
      case "ai_answer_mode":
        return (
          <div style={{ display: "flex", gap: 8 }} role="radiogroup" aria-label={label(k)}>
            {(Object.keys(s.modes) as (keyof typeof s.modes)[]).map((m) => (
              <Radio key={m} name={k} checked={value(k) === m} onChange={() => edit && put(k, m)} title={s.modes[m]} />
            ))}
          </div>
        );
      case "ladder": {
        const steps = (value(k) as string[] | null) ?? [];
        return (
          <div style={{ display: "flex", gap: 8 }}>
            {steps.map((step, i) => (
              <select
                key={i}
                className="c-input"
                aria-label={s.ladderStep(i + 1)}
                disabled={!edit}
                value={step}
                onChange={(e) => put(k, steps.map((p, j) => (j === i ? e.target.value : p)))}
              >
                {LADDER_STEPS.map((p) => (
                  <option key={p} value={p}>
                    {adminCopy.penalties[p]}
                  </option>
                ))}
              </select>
            ))}
          </div>
        );
      }
      case "sla_at_risk_ratio":
      case "abuse_dismissed_ratio_min":
        return num(k, 120, 0.05);
      default:
        return typeof snap.values[k] === "number" || NULLABLE.has(k) ? num(k) : <span className="c-muted">{show(k, value(k))}</span>;
    }
  }

  const rows = [
    ...ROWS[tab].filter((k) => k === "band" || k in cfg.values),
    ...(tab === "abuse" ? Object.keys(cfg.values).filter((k) => k.startsWith("abuse_") && !ROWS.abuse.includes(k)).sort() : []),
  ];

  return (
    <AdminShell
      nav="settings"
      title={s.title}
      topRight={confirming ? "" : <span className="c-muted">{s.seniorOnly}</span>}
      overlay={
        confirming && (
          <ConfirmDialog
            keys={pending}
            before={cfg.values}
            after={draft}
            initialReason={preset?.reason ?? ""}
            onClose={() => setConfirming(false)}
            onSaved={() => {
              setConfirming(false);
              setDraft({});
              void load();
            }}
            onPartial={() => void load()}
          />
        )
      }
    >
      <Tabs items={(Object.keys(s.tabs) as Tab[]).map((key) => ({ key, label: s.tabs[key] }))} value={tab} onChange={setTab} />
      <div className="c-card" style={{ padding: "6px 22px" }}>
        {rows.length === 0 ? (
          <p className="c-muted">{s.abuseEmpty}</p>
        ) : (
          rows.map((k) => {
            const [b, sub] = k === "band" ? [s.band.label, s.band.sub] : (s.keys[k] ?? [k, ""]);
            return (
              <div className="c-settingrow" key={k}>
                <div className="lbl2">
                  <b dir={s.keys[k] || k === "band" ? undefined : "ltr"}>{b}</b>
                  <span>{sub}</span>
                </div>
                <div>{control(k)}</div>
                <div className="now">{k === "band" ? changed(...BAND) : changed(k)}</div>
              </div>
            );
          })
        )}
      </div>
      {tab === "pipeline" && (
        <div className="c-lock">
          <Icon name="lock" />
          <span>
            <b>{s.regionBlur.title}</b> {s.regionBlur.body}
          </span>
        </div>
      )}
      {tab === "pipeline" && "price_per_1k" in cfg.values && (
        <Prices
          prices={(value("price_per_1k") as Record<string, number> | null) ?? {}}
          models={[cfg.values.model_id, cfg.values.escalation_model_id].filter((m): m is string => typeof m === "string" && m !== "")}
          edit={edit}
          now={changed("price_per_1k")}
          onChange={(v) => put("price_per_1k", v)}
        />
      )}
      {tab === "sla" && <Pauses edit={edit} now={now} />}
      {edit && pending.length > 0 && (
        <div className="c-decbar">
          <span className="c-muted">{s.pending(pending.length)}</span>
          <span className="sp" />
          <Button variant="ghost" onClick={() => setDraft({})}>
            {s.cancel}
          </Button>
          <Button variant="pri" onClick={() => setConfirming(true)}>
            {s.saveOpen}
          </Button>
        </div>
      )}
    </AdminShell>
  );
}

/**
 * The lab's two-thumb slider: two native ranges over the `.c-slider` track,
 * widened by half a thumb on each side so a thumb's centre sits at its value.
 * RTL: 0 is at the inline start (right), as the lab draws it.
 */
function Band({ low, high, disabled, onChange }: { low: number; high: number; disabled: boolean; onChange: (k: string, v: number) => void }) {
  const range = (k: "low_max" | "high_min", v: number, min: number, max: number) => (
    <input
      type="range"
      min={0}
      max={1}
      step={0.01}
      value={v}
      disabled={disabled}
      aria-label={label(k)}
      aria-valuetext={v.toFixed(2)}
      onChange={(e) => onChange(k, Math.min(max, Math.max(min, Number(e.target.value))))}
    />
  );
  return (
    <>
      <div className="c-slider band">
        <b style={{ insetInlineStart: `${low * 100}%`, width: `${(high - low) * 100}%` }} />
        {range("low_max", low, 0, Math.round((high - 0.01) * 100) / 100)}
        {range("high_min", high, Math.round((low + 0.01) * 100) / 100, 1)}
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5, color: "#8A93B5", marginTop: 8 }}>
        <span>{s.band.approve(low.toFixed(2))}</span>
        <span>{s.band.human}</span>
        <span>{s.band.flag(high.toFixed(2))}</span>
      </div>
    </>
  );
}

/** Lab aSettingConfirm: old → new per key, a required reason; keys are saved one by one. */
function ConfirmDialog({
  keys,
  before,
  after,
  initialReason,
  onClose,
  onSaved,
  onPartial,
}: {
  keys: string[];
  before: Record<string, unknown>;
  after: Record<string, unknown>;
  initialReason: string;
  onClose: () => void;
  onSaved: () => void;
  onPartial: () => void;
}) {
  const { api } = useSettings();
  const [reason, setReason] = useState(initialReason);
  const [error, setError] = useState<SettingsErrorCode | null>(null);
  const [busy, setBusy] = useState(false);
  // Keep the band ordered at every step: raising it moves the upper threshold first.
  const raising = Number(after.high_min ?? before.high_min) > Number(before.high_min);
  const rank = (k: string) => (k === "high_min" ? (raising ? 0 : 1) : k === "low_max" ? (raising ? 1 : 0) : 2);
  const ordered = [...keys].sort((a, b) => rank(a) - rank(b));
  const notes = [...new Set(keys.map(tabOf))].map((t) => s.confirm.note[t]).filter(Boolean);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      for (const k of ordered) await api.setConfig(k, after[k], reason.trim());
      onSaved();
    } catch (e) {
      setError(e instanceof SettingsError ? e.code : "network");
      onPartial();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      title={s.confirm.title}
      icon="sliders"
      onClose={onClose}
      error={error && s.errors[error]}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {s.cancel}
          </Button>
          <Button variant="pri" icon="check" disabled={busy || !reason.trim() || keys.length === 0} onClick={() => void save()}>
            {s.confirm.save}
          </Button>
        </>
      }
    >
      {ordered.map((k) => (
        <div
          key={k}
          className="c-card"
          style={{ background: "#F3F5FC", boxShadow: "none", padding: "14px 18px", display: "flex", justifyContent: "space-between", alignItems: "center" }}
        >
          <span>{label(k)}</span>
          <span className="c-diff">
            <s>{show(k, before[k])}</s>
            <Icon name="chevl" />
            <b>{show(k, after[k])}</b>
          </span>
        </div>
      ))}
      {notes.map((n) => (
        <p key={n}>{n}</p>
      ))}
      <Field label={s.confirm.reason} multiline autoFocus maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
    </Dialog>
  );
}

/**
 * Not in the locked lab: price_per_1k, one row per configured model and per
 * model already priced. An emptied field drops that model from the list.
 */
function Prices({
  prices,
  models,
  edit,
  now,
  onChange,
}: {
  prices: Record<string, number>;
  models: string[];
  edit: boolean;
  now: string;
  onChange: (v: Record<string, number>) => void;
}) {
  const ids = [...new Set([...models, ...Object.keys(prices)])];
  return (
    <div className="c-card" style={{ padding: "6px 22px" }}>
      <div className="c-settingrow">
        <div className="lbl2">
          <b>{s.prices.title}</b>
          <span>{s.prices.sub}</span>
        </div>
        <div />
        <div className="now">{now}</div>
      </div>
      {ids.map((id) => (
        <div className="c-settingrow" key={id}>
          <div className="lbl2">
            <b dir="ltr" style={{ textAlign: "right" }}>
              {id}
            </b>
          </div>
          <div>
            <input
              className="c-input"
              type="number"
              min={0}
              step="any"
              style={{ width: 120 }}
              aria-label={id}
              disabled={!edit}
              value={prices[id] ?? ""}
              onChange={(e) => {
                const rest = { ...prices };
                delete rest[id];
                onChange(e.target.value === "" ? rest : { ...prices, [id]: Number(e.target.value) });
              }}
            />
          </div>
          <div />
        </div>
      ))}
    </div>
  );
}

/** Not in the locked lab (plan §10 q7): the Shabbat / Yom Tov pause windows; senior admins add and remove. */
function Pauses({ edit, now }: { edit: boolean; now: number }) {
  const { api } = useSettings();
  const p = s.pauses;
  const [rows, setRows] = useState<SlaPause[] | null>(null);
  const [form, setForm] = useState({ starts: "", ends: "", label: "" });
  const [ask, setAsk] = useState<null | { kind: "add" } | { kind: "remove"; row: SlaPause }>(null);
  const load = useCallback(() => api.pauses().then(setRows, () => setRows([])), [api]);
  useEffect(() => void load(), [load]);
  const valid = form.starts && form.ends && Date.parse(form.ends) > Date.parse(form.starts) && Date.parse(form.ends) > now;

  return (
    <div className="c-card">
      <h3>{p.title}</h3>
      <p className="c-muted" style={{ margin: 0 }}>
        {p.sub}
      </p>
      {rows && rows.length === 0 ? (
        <p className="c-muted">{p.empty}</p>
      ) : (
        <Table columns={[p.columns.starts, p.columns.ends, p.columns.label, ""]}>
          {(rows ?? []).map((r) => (
            <tr key={r.id}>
              <td className="num">{dmyhm(r.starts_at)}</td>
              <td className="num">{dmyhm(r.ends_at)}</td>
              <td>{r.label ?? "—"}</td>
              <td style={{ textAlign: "end" }}>
                {edit && (
                  <Button variant="ghost" small onClick={() => setAsk({ kind: "remove", row: r })}>
                    {p.remove}
                  </Button>
                )}
              </td>
            </tr>
          ))}
        </Table>
      )}
      {edit && (
        <div style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
          <Field label={p.columns.starts} type="datetime-local" value={form.starts} onChange={(e) => setForm({ ...form, starts: e.target.value })} />
          <Field label={p.columns.ends} type="datetime-local" value={form.ends} onChange={(e) => setForm({ ...form, ends: e.target.value })} />
          <Field label={p.label} maxLength={100} value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} />
          <Button icon="plus" disabled={!valid} onClick={() => setAsk({ kind: "add" })}>
            {p.add}
          </Button>
        </div>
      )}
      {ask && (
        <ReasonDialog
          title={ask.kind === "add" ? p.addTitle : p.removeTitle}
          summary={
            ask.kind === "add"
              ? `${dmyhm(new Date(form.starts).toISOString())} – ${dmyhm(new Date(form.ends).toISOString())}`
              : `${dmyhm(ask.row.starts_at)} – ${dmyhm(ask.row.ends_at)}`
          }
          onClose={() => setAsk(null)}
          run={async (reason) => {
            if (ask.kind === "add") {
              await api.addPause(new Date(form.starts).toISOString(), new Date(form.ends).toISOString(), form.label.trim() || null, reason);
              setForm({ starts: "", ends: "", label: "" });
            } else {
              await api.removePause(ask.row.id, reason);
            }
            setAsk(null);
            void load();
          }}
        />
      )}
    </div>
  );
}

function ReasonDialog({ title, summary, onClose, run }: { title: string; summary: string; onClose: () => void; run: (reason: string) => Promise<void> }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<SettingsErrorCode | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Dialog
      title={title}
      icon="clock"
      onClose={onClose}
      error={error && s.errors[error]}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {s.cancel}
          </Button>
          <Button
            variant="pri"
            icon="check"
            disabled={busy || !reason.trim()}
            onClick={() => {
              setBusy(true);
              run(reason.trim()).catch((e: unknown) => {
                setError(e instanceof SettingsError ? e.code : "network");
                setBusy(false);
              });
            }}
          >
            {s.confirm.save}
          </Button>
        </>
      }
    >
      <p className="num">{summary}</p>
      <Field label={s.confirm.reason} multiline autoFocus maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
    </Dialog>
  );
}

import { useState } from "react";
import {
  DIRECT_PENALTIES,
  LADDER_RULES,
  type CaseDecision,
  type DirectRule,
  type LadderRule,
  type LadderStep,
  type RuleKey,
  type TargetKind,
} from "../../api/admin";
import { Button } from "../../components/Button";
import { Dialog } from "../../components/Dialog";
import { Check, Field, Radio } from "../../components/Field";
import { Icon, type IconName } from "../../components/Icon";
import { adminCopy as c } from "../../copy/admin";
import { dm, dmyhm } from "./context";

const DIRECT_RULES = Object.keys(DIRECT_PENALTIES) as DirectRule[];
const REMOVE_DIRECT: readonly DirectRule[] = ["dangerous_misinformation"];
const isDirect = (r: RuleKey | null): r is DirectRule => !!r && r in DIRECT_PENALTIES;
const HOURS = { suspension_24h: 24, suspension_7d: 168 } as const;
const label = { fontSize: 13.5, color: "#5A6488" } as const;
const column = { display: "flex", flexDirection: "column", gap: 8 } as const;

/** One rule column (lab aPenalty), shared by the penalty and removal dialogs. */
function RuleList({
  direct,
  rules = direct ? DIRECT_RULES : LADDER_RULES,
  rule,
  onChange,
}: {
  direct?: boolean;
  rules?: readonly RuleKey[];
  rule: RuleKey | null;
  onChange: (r: RuleKey) => void;
}) {
  return (
    <>
      <b style={label}>{direct ? c.penaltyDialog.direct : c.penaltyDialog.ladder}</b>
      {rules.map((r) => (
        <Radio key={r} name="rule" danger={direct} checked={rule === r} onChange={() => onChange(r)} title={c.rules[r]} />
      ))}
    </>
  );
}

export interface PenaltyTarget {
  name: string;
  activeStrikes: number;
  /** The server's ladder proposal (case_get subject.ladder_proposal). */
  proposal: LadderStep;
  /** What the phone's "because" line names. */
  content: { kind: TargetKind; created_at: string; media: boolean } | null;
  /** Text content that can still be removed. */
  canRemove: boolean;
  /** The configured ladder (case_get.ladder). */
  ladder: readonly LadderStep[];
}

/**
 * Lab `aPenalty` (fork 15): the proposal comes from active strikes; going lower
 * needs a reason; a step above the proposal is never offered.
 */
export function PenaltyDialog({
  target,
  initialRule = null,
  only,
  busy,
  error,
  onClose,
  onApply,
}: {
  target: PenaltyTarget;
  initialRule?: RuleKey | null;
  /** The one ladder rule on offer (a pattern case's warning: false_reporting). */
  only?: LadderRule;
  busy?: boolean;
  /** A server refusal shown in place; the dialog keeps what was typed. */
  error?: string | null;
  onClose: () => void;
  onApply: (d: Extract<CaseDecision, { type: "ladder" | "direct" }>) => void;
}) {
  const p = c.penaltyDialog;
  const [rule, setRule] = useState<RuleKey | null>(initialRule);
  const [lower, setLower] = useState(false);
  const [lowerTo, setLowerTo] = useState<LadderStep | null>(null);
  const [reason, setReason] = useState("");
  const [remove, setRemove] = useState(target.canRemove);
  const [directPenalty, setDirectPenalty] = useState<LadderStep | null>(null);
  const [strike, setStrike] = useState(false);

  const proposalAt = target.ladder.indexOf(target.proposal);
  const lowerSteps = target.ladder.slice(0, Math.max(0, proposalAt));
  const allowed: readonly LadderStep[] = isDirect(rule) ? DIRECT_PENALTIES[rule] : [];
  // A choice made under another direct rule never carries over.
  const chosen = directPenalty && allowed.includes(directPenalty) ? directPenalty : null;
  const penalty: LadderStep | null = isDirect(rule)
    ? allowed.length === 1
      ? allowed[0]!
      : chosen
    : lower
      ? lowerTo
      : target.proposal;
  const ready = !!rule && !!penalty && (isDirect(rule) || !lower || reason.trim() !== "") && !busy;

  const apply = () => {
    if (!ready) return;
    onApply(
      isDirect(rule)
        ? { type: "direct", rule_key: rule, penalty: penalty!, remove_content: remove, counts_as_strike: strike }
        : {
            type: "ladder",
            rule_key: rule as Exclude<RuleKey, DirectRule>,
            remove_content: remove,
            // Not lowering: no penalty, so the server applies its own (current) proposal.
            ...(lower ? { penalty: penalty!, reason: reason.trim() } : {}),
          }
    );
  };

  const because =
    target.content &&
    (target.content.media || target.content.kind === "profile_photo"
      ? c.because.media(dm(target.content.created_at))
      : target.content.kind === "user"
        ? null
        : c.because[target.content.kind](dm(target.content.created_at)));
  const shown = penalty ?? target.proposal;
  const preview = shown === "permanent_ban" || shown in HOURS;

  return (
    <Dialog
      wide
      icon="gavel"
      title={p.title(target.name)}
      error={error}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {p.cancel}
          </Button>
          <Button variant="pri" icon="gavel" disabled={!ready} onClick={apply}>
            {p.apply(c.penalties[shown])}
          </Button>
        </>
      }
    >
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 300px", gap: 22 }}>
        <div style={column}>
          <RuleList rules={only && [only]} rule={rule} onChange={setRule} />
        </div>
        <div style={column}>
          {!only && <RuleList direct rule={rule} onChange={setRule} />}
                <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 10 }}>
                  {isDirect(rule) ? (
                    <>
                      <b style={label}>{p.penalty}</b>
                      {allowed.length > 1 ? (
                        allowed.map((s) => (
                          <Radio key={s} name="direct-penalty" danger checked={chosen === s} onChange={() => setDirectPenalty(s)} title={c.penalties[s]} />
                        ))
                      ) : (
                        <b>{c.penalties[allowed[0]!]}</b>
                      )}
                      <Check checked={strike} onChange={setStrike}>
                        {p.strike}
                      </Check>
                    </>
                  ) : (
                    <>
                      <b style={label}>{p.scale}</b>
                      <div className="c-ladder">
                        {target.ladder.map((s, i) => (
                          <span key={s} className={i < proposalAt ? "past" : i === proposalAt ? "next" : undefined}>
                            <b>{c.ladderShort[s]}</b>
                            {i + 1}
                          </span>
                        ))}
                      </div>
                      <p style={{ fontSize: 13.5 }}>
                        {p.thisWillBe(c.strikes(target.activeStrikes), c.ordinal(target.activeStrikes + 1))}{" "}
                        <b>{p.proposal(c.penalties[target.proposal])}</b>
                      </p>
                      {lowerSteps.length > 0 && (
                        <Check checked={lower} onChange={setLower}>
                          {p.lower}
                        </Check>
                      )}
                      {lower && (
                        <>
                          {lowerSteps.map((s) => (
                            <Radio key={s} name="lower" checked={lowerTo === s} onChange={() => setLowerTo(s)} title={c.penalties[s]} />
                          ))}
                          <Field multiline label={p.reason} value={reason} onChange={(e) => setReason(e.target.value)} />
                        </>
                      )}
                    </>
                  )}
                  {target.canRemove && (
                    <Check checked={remove} onChange={setRemove}>
                      {p.remove}
                    </Check>
                  )}
                </div>
        </div>
        <div style={column}>
          <b style={label}>{p.preview}</b>
          {preview && rule && (
            <div className="c-mini">
              <b>{shown === "permanent_ban" ? p.previewBanned : p.previewTitle}</b>
              <span>{p.previewReason(c.rules[rule]!)}</span>
              {because && <span>{p.previewBecause(because)}</span>}
              {shown in HOURS && (
                <span>{p.previewUntil(dmyhm(new Date(Date.now() + HOURS[shown as keyof typeof HOURS] * 3_600_000).toISOString()))}</span>
              )}
              <span className="c-mute">{p.previewAppeal}</span>
            </div>
          )}
          <span className="c-hint">{p.hint}</span>
        </div>
      </div>
    </Dialog>
  );
}

/** Lab `aBanConfirm`: every permanent ban needs the display name typed exactly (no ordinal for a direct rule). */
export function BanConfirm({
  name,
  ordinal,
  initial = "",
  busy,
  error,
  onClose,
  onConfirm,
}: {
  name: string;
  /** The ladder offense number; omitted for a direct-rule ban. */
  ordinal?: number;
  initial?: string;
  busy?: boolean;
  error?: string | null;
  onClose: () => void;
  onConfirm: (typed: string) => void;
}) {
  const [typed, setTyped] = useState(initial);
  const [lead, who, rest] = ordinal ? c.ban.body(c.ordinal(ordinal), name) : c.ban.bodyDirect(name);
  const ok = typed === name && !busy;
  return (
    <Dialog
      icon="ban"
      tone="dng"
      title={c.ban.title}
      error={error}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {c.ban.cancel}
          </Button>
          <Button variant="dng" icon="ban" disabled={!ok} onClick={() => ok && onConfirm(typed)}>
            {c.ban.confirm}
          </Button>
        </>
      }
    >
      <p>
        {lead}
        <b>{who}</b>
        {rest}
      </p>
      <Field label={c.ban.field(name)} value={typed} autoFocus autoComplete="off" onChange={(e) => setTyped(e.target.value)} />
    </Dialog>
  );
}

/** The server checks `reported_on <= current_date` in UTC, so the cap is the UTC date. */
const today = () => new Date().toISOString().slice(0, 10);

/** Lab `aMinors`: ban + automatic legal hold + the offline authorities record (agency, date not in the future, reference). */
export function MinorsDialog({
  by,
  busy,
  error,
  onClose,
  onConfirm,
}: {
  by: string;
  busy?: boolean;
  error?: string | null;
  onClose: () => void;
  onConfirm: (a: { agency: string; reported_on: string; reference: string; note?: string }) => void;
}) {
  const m = c.minors;
  const max = today();
  const [agency, setAgency] = useState("");
  const [date, setDate] = useState(max);
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  // ISO dates compare as strings.
  const ok = agency.trim() !== "" && reference.trim() !== "" && date !== "" && date <= max && !busy;
  return (
      <Dialog
        wide
        width={720}
        icon="shield"
        tone="dng"
        title={m.title}
        error={error}
        onClose={onClose}
        footer={
          <>
            <Button variant="ghost" onClick={onClose}>
              {m.cancel}
            </Button>
            <Button
              variant="dng"
              icon="shield"
              disabled={!ok}
              onClick={() =>
                ok &&
                onConfirm({ agency: agency.trim(), reported_on: date, reference: reference.trim(), ...(note.trim() ? { note: note.trim() } : {}) })
              }
            >
              {m.confirm}
            </Button>
          </>
        }
      >
        <div className="c-banner red">
          <Icon name="alert" />
          <span>{m.banner}</span>
        </div>
        <div style={column}>
          {m.checks.map((t) => (
            // Informational: all three happen; the boxes show it.
            <div key={t} className="c-check">
              <span className="bx on">
                <Icon name="check" strokeWidth={3} />
              </span>
              <span>{t}</span>
            </div>
          ))}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
          <Field label={m.agency} placeholder={m.agencyPh} value={agency} onChange={(e) => setAgency(e.target.value)} />
          <Field label={m.date} type="date" max={max} value={date} onChange={(e) => setDate(e.target.value)} />
          <Field label={m.reference} value={reference} onChange={(e) => setReference(e.target.value)} />
          <Field label={m.by} value={by} readOnly />
        </div>
        <Field multiline label={m.note} placeholder={m.notePh} value={note} onChange={(e) => setNote(e.target.value)} />
        <p style={{ fontSize: 13.5 }}>{m.offline}</p>
      </Dialog>
  );
}

/** A reason before a logged look (lab aExpandReason; the reporter reveal reuses it). */
export function ReasonDialog({
  copy,
  icon,
  initial = "",
  busy,
  error,
  onClose,
  onConfirm,
}: {
  copy: { title: string; body: string; reason: string; cancel: string; confirm: string };
  icon: IconName;
  initial?: string;
  busy?: boolean;
  error?: string | null;
  onClose: () => void;
  onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState(initial);
  const ok = reason.trim() !== "" && !busy;
  return (
    <Dialog
      icon={icon}
      tone="amb"
      title={copy.title}
      error={error}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {copy.cancel}
          </Button>
          <Button variant="pri" disabled={!ok} onClick={() => ok && onConfirm(reason.trim())}>
            {copy.confirm}
          </Button>
        </>
      }
    >
      <p>{copy.body}</p>
      <Field multiline autoFocus label={copy.reason} value={reason} onChange={(e) => setReason(e.target.value)} />
    </Dialog>
  );
}

/**
 * Not in the lab: "remove content" still names the rule it breaks (case_decide
 * needs one). Only the ladder rules and dangerous misinformation: the other
 * direct rules always carry a penalty (minors risk also the authorities record).
 */
export function RemoveDialog({
  initialRule = null,
  busy,
  error,
  onClose,
  onConfirm,
}: {
  initialRule?: RuleKey | null;
  busy?: boolean;
  error?: string | null;
  onClose: () => void;
  onConfirm: (rule: RuleKey) => void;
}) {
  const [rule, setRule] = useState<RuleKey | null>(initialRule);
  return (
    <Dialog
      wide
      icon="trash"
      title={c.removeDialog.title}
      error={error}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {c.removeDialog.cancel}
          </Button>
          <Button variant="pri" icon="trash" disabled={!rule || busy} onClick={() => rule && onConfirm(rule)}>
            {c.removeDialog.confirm}
          </Button>
        </>
      }
    >
      <p>{c.removeDialog.body}</p>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 22 }}>
        <div style={column}>
          <RuleList rule={rule} onChange={setRule} />
        </div>
        <div style={column}>
          <RuleList direct rules={REMOVE_DIRECT} rule={rule} onChange={setRule} />
        </div>
      </div>
    </Dialog>
  );
}

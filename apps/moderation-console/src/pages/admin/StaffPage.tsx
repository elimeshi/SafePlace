import { useCallback, useEffect, useId, useState } from "react";
import type { StaffRole } from "@safeplace/visibility-policy";
import { SettingsError, type InviteResult, type SettingsErrorCode, type StaffMember } from "../../api/settings";
import { useSession } from "../../auth/SessionContext";
import { Button } from "../../components/Button";
import { Dialog } from "../../components/Dialog";
import { Empty } from "../../components/Empty";
import { Field, Radio } from "../../components/Field";
import { Icon } from "../../components/Icon";
import { Pill } from "../../components/Pill";
import { Table } from "../../components/Table";
import { adminCopy, settingsCopy, staffCopy as c } from "../../copy/admin";
import { shellCopy } from "../../copy/shell";
import { useNow } from "../review/context";
import { AdminShell, dmy, when } from "./context";
import { useSettings } from "./SettingsContext";

const ROLES: readonly StaffRole[] = ["reviewer", "admin", "senior_admin"];
const errorText = (e: unknown) => settingsCopy.errors[e instanceof SettingsError ? e.code : "network"];

/** "היום 10:30", "אתמול 15:48", else "02.11.2026" (lab aStaff). */
const lastSeen = (at: string | null, now: number) => {
  if (!at) return "—";
  const w = when(at, now);
  return /^\d/.test(w) ? dmy(at) : w;
};

type Open = null | { kind: "invite" } | { kind: "role" | "deactivate" | "reactivate"; m: StaffMember };

/**
 * Lab `aStaff` and `aInvite` (fork 5, §3.2): admins read the list (emails come
 * masked); senior admins invite, change roles, deactivate and reactivate, each
 * change with a reason.
 */
export function StaffPage() {
  const role = useSession().state?.me?.role;
  const { api, preset } = useSettings();
  const now = useNow(60_000);
  const senior = role === "senior_admin";
  const [rows, setRows] = useState<StaffMember[] | null | "error">(null);
  const [open, setOpen] = useState<Open>(preset?.invite ? { kind: "invite" } : null);

  const load = useCallback(() => api.staff().then(setRows, () => setRows("error")), [api]);
  useEffect(() => void load(), [load]);
  const close = (reload: boolean) => {
    setOpen(null);
    if (reload) void load();
  };

  return (
    <AdminShell
      nav="staff"
      title={c.title}
      topRight={
        senior && !open ? (
          <Button variant="pri" icon="plus" onClick={() => setOpen({ kind: "invite" })}>
            {c.invite}
          </Button>
        ) : (
          ""
        )
      }
      overlay={
        open?.kind === "invite" ? (
          <InviteDialog onClose={close} />
        ) : open?.kind === "role" ? (
          <RoleDialog m={open.m} onClose={close} />
        ) : open ? (
          <StateDialog kind={open.kind} m={open.m} onClose={close} />
        ) : null
      }
    >
      {rows === "error" ? (
        <Empty icon="wifi" tone="dng" title={adminCopy.error.heading} body={adminCopy.error.body}>
          <Button variant="pri" icon="refresh" onClick={() => void load()}>
            {adminCopy.error.retry}
          </Button>
        </Empty>
      ) : (
        <Table columns={[c.columns.name, c.columns.email, c.columns.role, c.columns.mfa, c.columns.lastSeen, c.columns.state, ""]}>
          {(rows ?? []).map((m) => {
            const state = !m.active ? "inactive" : m.mfa ? "active" : "invited";
            return (
              <tr key={m.user_id}>
                <td>
                  <b>{m.display_name}</b>
                </td>
                <td style={{ direction: "ltr", textAlign: "right" }} title={m.email ?? undefined}>
                  {m.email ? `${m.email.split("@")[0]}@…` : "—"}
                </td>
                <td>{shellCopy.role[m.role]}</td>
                <td>
                  {m.mfa ? (
                    <Pill color="#2F855A" bg="#EAF5EF" icon="check">
                      {c.mfaOn}
                    </Pill>
                  ) : (
                    <Pill color="#B7791F" bg="#FBF3E2">
                      {c.mfaOff}
                    </Pill>
                  )}
                </td>
                <td>{lastSeen(m.last_sign_in_at, now)}</td>
                <td>{state === "active" ? c.state.active : <span className="c-mute">{c.state[state]}</span>}</td>
                <td style={{ textAlign: "end" }}>
                  {senior && !m.active && (
                    <Button variant="ghost" small onClick={() => setOpen({ kind: "reactivate", m })}>
                      {c.actions.reactivate}
                    </Button>
                  )}
                  {senior && m.active && (
                    <>
                      <Button variant="ghost" small onClick={() => setOpen({ kind: "role", m })}>
                        {c.actions.role}
                      </Button>
                      <Button variant="ghost" small onClick={() => setOpen({ kind: "deactivate", m })}>
                        {c.actions.deactivate}
                      </Button>
                    </>
                  )}
                </td>
              </tr>
            );
          })}
        </Table>
      )}
    </AdminShell>
  );
}

/** Lab aInvite: the form (not in the lab), then the one-time link to pass on. No email is sent. */
function InviteDialog({ onClose }: { onClose: (reload: boolean) => void }) {
  const { api, preset } = useSettings();
  const p = preset?.invite;
  const roleId = useId();
  const [name, setName] = useState(p?.name ?? "");
  const [role, setRole] = useState<StaffRole>(p?.role ?? "reviewer");
  const [email, setEmail] = useState(p?.email ?? "");
  const [result, setResult] = useState<InviteResult | null>(p?.result ?? null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const done = result !== null;

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      setResult(await api.invite(email.trim(), role, name.trim()));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      title={c.invite}
      icon="key"
      onClose={() => onClose(done)}
      error={error}
      footer={
        done ? (
          <Button variant="pri" onClick={() => onClose(true)}>
            {c.done}
          </Button>
        ) : (
          <>
            <Button variant="ghost" onClick={() => onClose(false)}>
              {settingsCopy.cancel}
            </Button>
            <Button variant="pri" disabled={busy || !name.trim() || !email.includes("@")} onClick={() => void submit()}>
              {c.form.submit}
            </Button>
          </>
        )
      }
    >
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
        <Field label={c.form.name} maxLength={80} readOnly={done} value={name} onChange={(e) => setName(e.target.value)} />
        {done ? (
          <Field label={c.form.role} readOnly value={shellCopy.role[role]} />
        ) : (
          <div className="c-field">
            <label htmlFor={roleId}>{c.form.role}</label>
            <select id={roleId} className="c-input" value={role} onChange={(e) => setRole(e.target.value as StaffRole)}>
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {shellCopy.role[r]}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
      <Field
        label={c.form.email}
        type="email"
        dir="ltr"
        style={{ textAlign: "right" }}
        readOnly={done}
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
      {result && (
        <div className="c-banner red" role="status" style={result.status === "invite" || result.status === "recovery" ? { background: "#EAF5EF", color: "#2F855A" } : undefined}>
          <Icon name={"link" in result ? "check" : "info"} />
          <span>{c.result[result.status]}</span>
        </div>
      )}
      {result && "link" in result && (
        <>
          <div className="c-link">
            <span>{result.link}</span>
            <Button
              variant="sec"
              small
              icon="copy"
              onClick={() => void navigator.clipboard?.writeText(result.link).then(() => setCopied(true), () => {})}
            >
              {copied ? c.copied : c.copy}
            </Button>
          </div>
          <span className="c-hint">{c.hint}</span>
        </>
      )}
    </Dialog>
  );
}

/** Not in the lab. Nobody changes their own role; the server refuses anyway. */
function RoleDialog({ m, onClose }: { m: StaffMember; onClose: (reload: boolean) => void }) {
  const { api } = useSettings();
  const [role, setRole] = useState<StaffRole>(m.role);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<SettingsErrorCode | null>(null);
  const [busy, setBusy] = useState(false);
  const save = () => {
    setBusy(true);
    api.setRole(m.user_id, role, reason.trim()).then(
      () => onClose(true),
      (e: unknown) => {
        setError(e instanceof SettingsError ? e.code : "network");
        setBusy(false);
      }
    );
  };
  return (
    <Dialog
      title={`${c.roleDialog.title} · ${m.display_name}`}
      icon="key"
      onClose={() => onClose(false)}
      error={error && settingsCopy.errors[error]}
      footer={
        <>
          <Button variant="ghost" onClick={() => onClose(false)}>
            {settingsCopy.cancel}
          </Button>
          <Button variant="pri" icon="check" disabled={busy || role === m.role || !reason.trim()} onClick={save}>
            {c.roleDialog.save}
          </Button>
        </>
      }
    >
      <div role="radiogroup" style={{ display: "grid", gap: 8 }}>
        {ROLES.map((r) => (
          <Radio key={r} name="role" checked={role === r} onChange={() => setRole(r)} title={shellCopy.role[r]} />
        ))}
      </div>
      <Field label={settingsCopy.confirm.reason} multiline maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
    </Dialog>
  );
}

/**
 * Not in the lab. Deactivation is instant (every console call re-checks
 * `active`); reactivation restores the same role and 2FA. Both need a reason.
 */
function StateDialog({ kind, m, onClose }: { kind: "deactivate" | "reactivate"; m: StaffMember; onClose: (reload: boolean) => void }) {
  const { api } = useSettings();
  const t = kind === "deactivate" ? c.deactivateDialog : c.reactivateDialog;
  const [reason, setReason] = useState("");
  const [error, setError] = useState<SettingsErrorCode | null>(null);
  const [busy, setBusy] = useState(false);
  const run = () => {
    setBusy(true);
    api[kind](m.user_id, reason.trim()).then(
      () => onClose(true),
      (e: unknown) => {
        setError(e instanceof SettingsError ? e.code : "network");
        setBusy(false);
      }
    );
  };
  return (
    <Dialog
      title={t.title}
      icon={kind === "deactivate" ? "alert" : "key"}
      tone={kind === "deactivate" ? "dng" : undefined}
      onClose={() => onClose(false)}
      error={error && settingsCopy.errors[error]}
      footer={
        <>
          <Button variant="ghost" onClick={() => onClose(false)}>
            {settingsCopy.cancel}
          </Button>
          <Button variant={kind === "deactivate" ? "dng" : "pri"} disabled={busy || !reason.trim()} onClick={run}>
            {t.confirm}
          </Button>
        </>
      }
    >
      <p>{t.body(m.display_name)}</p>
      <Field label={settingsCopy.confirm.reason} multiline autoFocus maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
    </Dialog>
  );
}

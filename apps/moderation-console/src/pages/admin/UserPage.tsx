import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import type { UserHit, UserPage as User } from "../../api/admin";
import { Button } from "../../components/Button";
import { Empty } from "../../components/Empty";
import { Icon } from "../../components/Icon";
import { Avatar, Pill } from "../../components/Pill";
import { Table } from "../../components/Table";
import { adminCopy as c, KIND_STYLE } from "../../copy/admin";
import { useNow } from "../review/context";
import { accountState, AdminShell, dmy, mmyyyy, shortId, StatusPill, useAdmin } from "./context";

const DAY = 86_400_000;
const UPHELD = ["penalized", "content_removed"];
const APPEAL = KIND_STYLE.penalty_appeal;

const Crumb = ({ name }: { name?: string }) => (
  <>
    <Link to="/admin/users">
      <Icon name="chevl" />
      {c.user.crumb}
    </Link>{" "}
    {name && <b>· {name}</b>}
  </>
);

/** `/admin/users/:id`; keyed by id. */
export function UserRoute() {
  const { id = "" } = useParams();
  return <UserView key={id} id={id} />;
}

/**
 * Lab `aUser`: status, strikes with expiry, actions and appeals, report counts,
 * open cases, legal holds. Numbers, never follower or membership lists (invariant #5).
 */
function UserView({ id }: { id: string }) {
  const { api } = useAdmin();
  const now = useNow(60_000);
  const [u, setU] = useState<User | null | "error">(null);
  const load = useCallback(() => api.user(id).then(setU, () => setU("error")), [api, id]);
  useEffect(() => void load(), [load]);

  if (u === "error" || !u) {
    return (
      <AdminShell nav="users" crumb={<Crumb />}>
        {u === "error" && (
          <Empty icon="wifi" tone="dng" title={c.error.heading} body={c.error.body}>
            <Button variant="pri" icon="refresh" onClick={() => void load()}>
              {c.error.retry}
            </Button>
          </Empty>
        )}
      </AdminShell>
    );
  }

  const x = c.user;
  const active = new Set(u.active_strikes.map((s) => s.action_id));
  const strikes = u.actions.filter((a) => active.has(a.id)).sort((a, b) => a.created_at.localeCompare(b.created_at));
  const expired = u.actions.filter((a) => a.strike_expires_at && !active.has(a.id) && a.appeal_status !== "overturned");
  const received = u.cases.filter((k) => k.kind === "report" && now - Date.parse(k.created_at) < 90 * DAY);
  const open = u.cases.filter((k) => k.status !== "resolved");
  const pct = Math.round((u.counts.reports_dismissed_ratio ?? 0) * 100);

  return (
    <AdminShell nav="users" crumb={<Crumb name={u.display_name} />}>
      <div className="c-cols">
        <div className="c-colmain">
          <div className="c-card" style={{ display: "flex", gap: 16, alignItems: "center" }}>
            <Avatar name={u.display_name} size={64} />
            <div style={{ flex: 1 }}>
              <b className="disp" style={{ fontSize: 22 }}>
                {u.display_name}
              </b>
              <div className="c-muted">
                <span dir="ltr">{shortId(u.id)}</span>
                {x.memberSince(mmyyyy(u.created_at))}
              </div>
            </div>
            <StatusPill state={accountState(u.account_status, u.suspended_until, now)} until={u.suspended_until} />
          </div>
          <div className="c-card">
            <h3>
              <Icon name="alert" />
              {x.strikes}
              <span className="sp" />
              <small>{x.strikeDays}</small>
            </h3>
            {strikes.map((a, i) => (
              <div key={a.id} className="c-strike">
                <span className="n">{i + 1}</span>
                <span>
                  <b>{a.rule_key && c.rules[a.rule_key]}</b> · {c.penalties[a.penalty_type]}{" "}
                  {a.appeal_status === "pending" && (
                    <Pill color={APPEAL.c} bg={APPEAL.bg}>
                      {x.appealPending}
                    </Pill>
                  )}
                </span>
                <span className="sp" />
                <span className="c-muted">
                  {dmy(a.created_at)} · {x.expires(dmy(a.strike_expires_at!))}
                </span>
              </div>
            ))}
            {expired.map((a) => (
              <div key={a.id} className="c-strike">
                <span className="n off">·</span>
                <span className="c-mute">
                  {[a.rule_key && c.rules[a.rule_key], c.penalties[a.penalty_type], dmy(a.created_at), x.expired].filter(Boolean).join(" · ")}
                </span>
              </div>
            ))}
            {strikes.length + expired.length === 0 && <div className="c-muted">{x.none}</div>}
          </div>
          {u.actions.length > 0 && (
            <div className="c-tablecard" style={{ flex: "0 0 auto" }}>
              <table className="c-table">
                <thead>
                  <tr>
                    <th>{x.columns.at}</th>
                    <th>{x.columns.decision}</th>
                    <th>{x.columns.rule}</th>
                    <th>{x.columns.by}</th>
                    <th>{x.columns.appeal}</th>
                  </tr>
                </thead>
                <tbody>
                  {u.actions.map((a) => (
                    <tr key={a.id}>
                      <td>{dmy(a.created_at)}</td>
                      <td>
                        <b>{c.penalties[a.penalty_type]}</b>
                        {a.content_removed && a.penalty_type !== "content_removed" && ` + ${x.plusRemoval[a.content_kind ?? "user"]}`}
                      </td>
                      <td>{a.rule_key && c.rules[a.rule_key]}</td>
                      <td>{a.decided_by_name ?? "—"}</td>
                      <td>
                        {a.appeal_status === "none" ? (
                          "—"
                        ) : (
                          <Pill color={APPEAL.c} bg={APPEAL.bg}>
                            {x.appealState[a.appeal_status]}
                          </Pill>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        <div className="c-colside">
          <div className="c-card">
            <h3>
              <Icon name="flag" />
              {x.reports}
            </h3>
            <dl className="c-kv">
              <dt>{x.filed}</dt>
              <dd>{x.filedValue(u.counts.reports_filed_90d, pct)}</dd>
              <dt>{x.received}</dt>
              <dd>{x.receivedValue(received.length, received.filter((k) => UPHELD.includes(k.resolution ?? "")).length)}</dd>
            </dl>
          </div>
          <div className="c-card">
            <h3>
              <Icon name="briefcase" />
              {x.openCases}
            </h3>
            <div className="c-muted">
              {open.length === 0
                ? x.none
                : open.map((k) => (
                    <div key={k.id}>
                      <Link to={`/admin/cases/${k.id}`}>#{shortId(k.id)}</Link> · {c.kinds[k.kind]}
                    </div>
                  ))}
            </div>
          </div>
          <div className="c-card">
            <h3>
              <Icon name="lock" />
              {x.holds}
            </h3>
            <div className="c-muted">
              {u.legal_holds.length === 0
                ? x.none
                : u.legal_holds.map((h) => (
                    <div key={h.id}>
                      {dmy(h.set_at)} · {h.reason}
                    </div>
                  ))}
            </div>
          </div>
          <div className="c-lock">
            <Icon name="info" />
            <span>{x.noLists}</span>
          </div>
        </div>
      </div>
    </AdminShell>
  );
}

/** `/admin/users?q=`: the rail search's results (user_search: exact name, user id, or content id). Not in the lab. */
export function UsersPage() {
  const { api } = useAdmin();
  const navigate = useNavigate();
  const now = useNow(60_000);
  const q = (useSearchParams()[0].get("q") ?? "").trim();
  const [hits, setHits] = useState<UserHit[] | null | "error">(null);
  useEffect(() => {
    setHits(null);
    if (q) api.searchUsers(q).then(setHits, () => setHits("error"));
  }, [api, q]);
  const s = c.search;

  return (
    <AdminShell nav="users" title={s.title}>
      {!q ? (
        <Empty icon="search" title={s.prompt} body={s.promptBody} />
      ) : hits === "error" ? (
        <Empty icon="wifi" tone="dng" title={c.error.heading} body={c.error.body} />
      ) : hits && hits.length === 0 ? (
        <Empty icon="search" title={s.empty} body={s.emptyBody} />
      ) : (
        hits && (
          <Table columns={[s.columns.name, s.columns.status, s.columns.matched]}>
            {hits.map((h) => (
              <tr
                key={`${h.user_id}-${h.matched}`}
                tabIndex={0}
                onClick={() => navigate(`/admin/users/${h.user_id}`)}
                onKeyDown={(e) => e.key === "Enter" && navigate(`/admin/users/${h.user_id}`)}
              >
                <td>
                  <b>{h.display_name}</b>
                </td>
                <td>
                  <StatusPill state={accountState(h.account_status, h.suspended_until, now)} until={h.suspended_until} />
                </td>
                <td>{s.matched[h.matched]}</td>
              </tr>
            ))}
          </Table>
        )
      )}
    </AdminShell>
  );
}

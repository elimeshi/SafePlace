import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { canDecideAppeal, type StaffActor } from "@safeplace/visibility-policy";
import {
  AdminError,
  type AbusePattern,
  type PatternReport,
  DEFAULT_LADDER,
  DIRECT_PENALTIES,
  type AdminCase,
  type AppealOutcome,
  type CaseDecision,
  type LadderRule,
  type MessageContext,
  type RuleKey,
} from "../../api/admin";
import { useSession } from "../../auth/SessionContext";
import { Button } from "../../components/Button";
import { Empty } from "../../components/Empty";
import { Check, Field, Radio } from "../../components/Field";
import { Icon, type IconName } from "../../components/Icon";
import { Avatar, Pill } from "../../components/Pill";
import { Table } from "../../components/Table";
import { adminCopy as c } from "../../copy/admin";
import { reviewCopy } from "../../copy/review";
import { clock, useNow } from "../review/context";
import { accountState, AdminShell, dm, dmy, hm, KindPill, LanePill, MediaChipView, monthYear, pct, rowLane, shortId, StatusPill, useAdmin, when } from "./context";
import { BanConfirm, MinorsDialog, PenaltyDialog, ReasonDialog, RemoveDialog } from "./dialogs";

/** case_message_context's largest window (5, 15 … 105). */
const MAX_BEFORE = 105;
type DialogKind = "penalty" | "ban" | "minors" | "expand" | "reveal" | "remove";
type Penalty = Extract<CaseDecision, { type: "ladder" | "direct" }>;
const CONTENT_ICON: Record<string, IconName> = { post: "file", comment: "comment", message: "msg" };
/** A report category preselects its ladder rule; the admin may pick any other. */
const CATEGORY_RULE: Record<string, LadderRule> = {
  harassment: "harassment",
  spam: "spam",
  misinformation: "misinformation",
  other: "other_inappropriate",
  false_reporting: "false_reporting",
};

/** `/admin/cases/:id`; keyed by id so every case starts clean. */
export function CaseRoute() {
  const { id = "" } = useParams();
  return <CasePage key={id} id={id} />;
}

const Crumb = ({ k }: { k?: AdminCase }) => (
  <>
    <Link to="/admin/cases">
      <Icon name="chevl" />
      {c.case.crumb}
    </Link>{" "}
    {k && (
      <>
        <b>· {c.case.title(shortId(k.id))}</b>
        <KindPill kind={k.kind} />
        {/* Lab aCasePattern: the case page names the real lane; only the list has the patterns tab. */}
        <LanePill lane={k.kind === "abuse_pattern" ? k.lane : rowLane(k)} />
      </>
    )}
  </>
);

const Card = ({ icon, title, small, children }: { icon: IconName; title: ReactNode; small?: ReactNode; children: ReactNode }) => (
  <div className="c-card">
    <h3>
      <Icon name={icon} />
      {title}
      {small && (
        <>
          <span className="sp" />
          <small>{small}</small>
        </>
      )}
    </h3>
    {children}
  </div>
);

/** Lab `aCaseReport`, `aCaseMessage`, `aExpandReason`, `aCaseProhibited`, `aCaseAppeal`, `aPenalty`, `aBanConfirm`, `aMinors`. */
function CasePage({ id }: { id: string }) {
  const { api, preset, setCount } = useAdmin();
  const me = useSession().state?.me;
  const navigate = useNavigate();
  const now = useNow();
  const [k, setK] = useState<AdminCase | null>(null);
  const [failed, setFailed] = useState(false);
  const [chat, setChat] = useState<MessageContext | null>(null);
  const [chatFailed, setChatFailed] = useState(false);
  const [before, setBefore] = useState(5);
  const [reporter, setReporter] = useState<string | null>(null);
  const [together, setTogether] = useState(!!preset?.together);
  const [dialog, setDialog] = useState<DialogKind | null>(preset?.dialog ?? null);
  const [pending, setPending] = useState<Penalty | null>(
    preset?.dialog === "ban"
      ? { type: "ladder", rule_key: "harassment", penalty: "permanent_ban" }
      : preset?.dialog === "minors"
        ? { type: "direct", rule_key: "minors_risk", penalty: "permanent_ban" }
        : null
  );
  const [busy, setBusy] = useState(false);
  /** A refusal to show: in the open dialog (it keeps what was typed), else as a toast. */
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Opens with the 5 earlier messages; a failure is shown, and the decision waits for the transcript.
  const loadChat = useCallback(() => {
    setChatFailed(false);
    return api.messageContext(id, 5).then(
      (m) => {
        setChat(m);
        setBefore(5);
      },
      () => setChatFailed(true)
    );
  }, [api, id]);
  // Opening a case takes it (30-minute lock), unless someone else holds it or it is closed.
  const load = useCallback(async () => {
    setFailed(false);
    try {
      let got = await api.get(id);
      if (got.status !== "resolved" && !got.taken) {
        try {
          const until = await api.take(id);
          got = { ...got, taken: true, taken_by_me: true, taken_until: until };
        } catch (e) {
          if (!(e instanceof AdminError) || e.code !== "taken_by_other") throw e;
          got = { ...got, taken: true };
        }
      }
      setK(got);
      if (got.target_kind === "message") void loadChat();
    } catch {
      setFailed(true);
    }
  }, [api, id, loadChat]);
  useEffect(() => void load(), [load]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  if (failed || !k) {
    return (
      <AdminShell nav="cases" crumb={<Crumb />} topRight="">
        {failed && (
          <Empty icon="wifi" tone="dng" title={c.error.heading} body={c.error.body}>
            <Button variant="pri" icon="refresh" onClick={() => void load()}>
              {c.error.retry}
            </Button>
          </Empty>
        )}
      </AdminShell>
    );
  }

  const mine = k.taken_by_me && k.status !== "resolved";
  const expired = mine && (!k.taken_until || Date.parse(k.taken_until) <= now);
  const live = mine && !expired;
  const canAct = live && !busy;
  // A message case is decided only after its transcript has loaded (never blind).
  const canDecide = canAct && (k.target_kind !== "message" || !!chat);
  const close = () => {
    setDialog(null);
    setError(null);
  };

  /**
   * Runs an action and maps a refusal to copy. Input errors keep the dialog
   * open with its text; a case that moved under us (resolved, taken, take
   * lapsed, siblings or proposal changed) is reloaded.
   */
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      const code = e instanceof AdminError ? e.code : "network";
      if ((code === "invalid" || code === "needs_reason") && dialog) {
        setError(c.errors[code]);
        return;
      }
      setDialog(null);
      setToast(c.errors[code]);
      if (code === "resolved" || code === "taken_by_other" || code === "needs_take" || code === "stale") void load();
    } finally {
      setBusy(false);
    }
  };
  const finish = () => {
    setCount(null);
    navigate("/admin/cases");
  };
  const siblings = together ? k.sibling_reports.map((s) => s.id) : [];
  const decide = (d: CaseDecision) =>
    run(async () => {
      await api.decide(k.id, d.type === "send_media" || !siblings.length ? d : { ...d, also_resolve: siblings });
      finish();
    });
  const onPenalty = (d: Penalty) => {
    // Every ban needs the typed name first; minors risk then the authorities record. A ladder
    // decision without `penalty` is the proposal: the server applies its own and reports drift.
    if ((d.penalty ?? k.subject?.ladder_proposal) === "permanent_ban") {
      setPending(d);
      setError(null);
      setDialog("ban");
    } else void decide(d);
  };
  const onBanName = (typed: string) => {
    const d = { ...pending!, confirm_name: typed };
    if (d.type === "direct" && d.rule_key === "minors_risk") {
      setPending(d);
      setError(null);
      setDialog("minors");
    } else void decide(d);
  };
  const retake = () =>
    run(async () => {
      await api.take(k.id);
      await load();
    });
  const release = () => void api.release(k.id).catch(() => {}).finally(finish);
  const expand = (reason: string) =>
    run(async () => {
      setChat(await api.messageContext(k.id, before + 10, reason));
      setBefore(before + 10);
      close();
    });
  const reveal = (reason: string) =>
    run(async () => {
      const r = await api.revealReporter(k.id, reason);
      setReporter(r.display_name ?? r.reporter_id);
      close();
    });

  const name = k.subject?.display_name ?? "";
  const content = k.content;
  const canRemove = !!content && !content.deleted && !content.removed && content.kind in CONTENT_ICON;
  const sendable = k.media.some((m) => m.levels && !m.removed) && k.media_waiting === 0;
  const initialRule: RuleKey | null =
    k.kind === "prohibited_media"
      ? "prohibited_media"
      : k.kind === "abuse_pattern"
        ? "false_reporting"
        : k.report
          ? (CATEGORY_RULE[k.report.category] ?? null)
          : null;

  const overlay =
    dialog === "penalty" && k.subject ? (
      <PenaltyDialog
        busy={busy}
        error={error}
        initialRule={initialRule}
        only={k.kind === "abuse_pattern" ? "false_reporting" : undefined}
        target={{
          name,
          activeStrikes: k.subject.active_strikes,
          proposal: k.subject.ladder_proposal,
          content: content && { kind: content.kind, created_at: content.created_at, media: k.kind === "prohibited_media" },
          canRemove,
          ladder: k.ladder ?? DEFAULT_LADDER,
        }}
        onClose={close}
        onApply={onPenalty}
      />
    ) : dialog === "ban" && pending ? (
      <BanConfirm
        name={name}
        ordinal={pending.type === "ladder" ? (k.subject?.active_strikes ?? 0) + 1 : undefined}
        initial={preset?.typed}
        busy={busy}
        error={error}
        onClose={close}
        onConfirm={onBanName}
      />
    ) : dialog === "minors" && pending ? (
      <MinorsDialog
        by={me?.display_name ?? ""}
        busy={busy}
        error={error}
        onClose={close}
        onConfirm={(authority) => void decide({ ...(pending as Extract<Penalty, { type: "direct" }>), authority })}
      />
    ) : dialog === "expand" ? (
      <ReasonDialog copy={c.expand} icon="msg" initial={preset?.typed} busy={busy} error={error} onClose={close} onConfirm={(r) => void expand(r)} />
    ) : dialog === "reveal" ? (
      <ReasonDialog copy={c.revealDialog} icon="eye" busy={busy} error={error} onClose={close} onConfirm={(r) => void reveal(r)} />
    ) : dialog === "remove" ? (
      <RemoveDialog
        initialRule={initialRule}
        busy={busy}
        error={error}
        onClose={close}
        onConfirm={(rule) => void decide({ type: "remove_content", rule_key: rule })}
      />
    ) : null;

  const topRight = live ? (
    <>
      <span className="c-timer">
        <Icon name="clock" />
        {c.case.taken(clock(Date.parse(k.taken_until!) - now))}
      </span>
      <Button variant="ghost" small onClick={release}>
        {c.case.release}
      </Button>
    </>
  ) : expired ? (
    <>
      <span className="c-timer late">
        <Icon name="clock" />
        {c.case.takeGone}
      </span>
      <Button variant="pri" small disabled={busy} onClick={() => void retake()}>
        {c.case.retake}
      </Button>
    </>
  ) : (
    <span className="c-muted">{k.status === "resolved" ? c.case.closed : c.case.takenByOther}</span>
  );

  const subjectCard = k.subject && <SubjectCard k={k} now={now} />;
  const decBar = (
    <div className="c-decbar">
      <Button small icon="check" disabled={!canDecide} onClick={() => void decide({ type: "dismiss" })}>
        {c.decide.dismiss}
      </Button>
      <Button variant="ghost" small icon="flag" disabled={!canDecide || k.kind !== "report" || !k.reporter} onClick={() => void decide({ type: "false_report" })}>
        {c.decide.falseReport}
      </Button>
      <Button small icon="trash" disabled={!canDecide || !canRemove} onClick={() => setDialog("remove")}>
        {c.decide.remove}
      </Button>
      <Button small icon="image" disabled={!canDecide || !sendable} onClick={() => void decide({ type: "send_media" })}>
        {c.decide.sendMedia}
      </Button>
      <span className="sp" />
      <Button variant="pri" icon="gavel" disabled={!canDecide || !k.subject} onClick={() => setDialog("penalty")}>
        {c.decide.penalty}
      </Button>
    </div>
  );

  const reportCard = k.report && (
    <Card icon="flag" title={c.case.report} small={when(k.created_at, now)}>
      <dl className="c-kv">
        <dt>{c.case.category}</dt>
        <dd>
          <b>{c.categories[k.report.category] ?? k.report.category}</b>
        </dd>
        {k.report.note && (
          <>
            <dt>{c.case.reporterNote}</dt>
            <dd className="c-quote">"{k.report.note}"</dd>
          </>
        )}
        {k.reporter && (
          <>
            <dt>{c.case.reporter}</dt>
            <dd>
              {reporter ?? c.case.reporterHidden(k.reporter.reports_last_30d, Math.round(k.reporter.dismissed_ratio * 100))}
              {!reporter && (
                <button type="button" className="c-link-btn" onClick={() => setDialog("reveal")}>
                  {c.case.reveal}
                </button>
              )}
            </dd>
          </>
        )}
      </dl>
      {k.sibling_reports.length > 0 && (
        <div style={{ marginTop: 14, paddingTop: 14, borderTop: "1px solid #E9ECF7" }}>
          <b style={{ fontSize: 14 }}>{c.case.siblings(k.sibling_reports.length)}</b>
          <div className="c-muted" style={{ margin: "6px 0 10px" }}>
            {k.sibling_reports.map((s) => `${c.categories[s.category] ?? s.category} · ${when(s.created_at, now)}`).join("  ·  ")}
          </div>
          <Check checked={together} onChange={setTogether}>
            {c.case.decideTogether(k.sibling_reports.length + 1)}
          </Check>
        </div>
      )}
    </Card>
  );

  const chips = (label?: string) =>
    k.media.length > 0 ? (
      <div style={{ marginTop: 12, display: "flex", gap: 8, flexWrap: "wrap" }}>
        {k.media.map((m) => (
          <MediaChipView key={m.id} chip={m} label={label} />
        ))}
      </div>
    ) : (
      <div className="c-muted" style={{ marginTop: 12 }}>
        {c.case.noMedia}
      </div>
    );
  const authored = (
    <>
      <div style={{ display: "flex", gap: 12 }}>
        <Avatar name={name || "?"} size={38} />
        <div>
          <b>{name}</b>
          {k.text && (
            <p className="c-quote" style={{ margin: "6px 0 0", fontSize: 15.5 }}>
              {k.text}
            </p>
          )}
        </div>
      </div>
      {content?.deleted && <div className="c-muted" style={{ marginTop: 12 }}>{c.case.deleted}</div>}
      {content?.deleted_by_owner && <div className="c-muted" style={{ marginTop: 12 }}>{c.case.deletedByOwner}</div>}
      {content?.removed && <div className="c-muted" style={{ marginTop: 12 }}>{c.case.removed}</div>}
    </>
  );
  const restored = k.pattern?.media_restored && (
    <div className="c-banner red" style={{ background: "#FBF3E2", color: "#8A5A0B" }} role="status">
      <Icon name="info" />
      <span>{c.case.mediaRestored}</span>
    </div>
  );
  const contentSmall = content && `${where(content)} · ${dm(content.created_at)} ${hm(content.created_at)}`;

  let main: ReactNode;
  let side: ReactNode;
  if (k.kind === "penalty_appeal" && k.appeal) {
    return (
      <AdminShell nav="cases" crumb={<Crumb k={k} />} topRight={topRight} overlay={toastEl(toast)}>
        <AppealView
          k={k}
          live={live}
          busy={busy}
          banner={restored}
          subjectCard={subjectCard}
          onDecide={(o, to, note) =>
            void run(async () => {
              await api.decideAppeal(k.id, o, to, note);
              finish();
            })
          }
          onNote={async (text) => {
            let ok = false;
            await run(async () => {
              await api.note(k.id, text);
              ok = true;
              await load();
            });
            return ok;
          }}
        />
      </AdminShell>
    );
  } else if (k.target_kind === "message") {
    main = (
      <>
        <Transcript
          chat={chat}
          failed={chatFailed}
          name={name}
          canExpand={before < MAX_BEFORE}
          onRetry={() => void loadChat()}
          onMore={() => setDialog("expand")}
        />
        {decBar}
      </>
    );
    side = (
      <>
        {reportCard}
        {subjectCard}
      </>
    );
  } else if (k.kind === "prohibited_media" && k.prohibited) {
    const g = reviewCopy.groups[k.prohibited.group];
    const strikes = k.subject?.active_strikes ?? 0;
    const ladder = k.ladder ?? DEFAULT_LADDER;
    const at = ladder.indexOf(k.subject?.ladder_proposal ?? "warning");
    const source = k.prohibited.source;
    main = (
      <>
        <div className="c-card">
          <h3>
            <Icon name="ban" color="#C53030" />
            {c.prohibited.title}
            <span className="sp" />
            <small>{when(k.prohibited.decided_at, now)}</small>
          </h3>
          <div style={{ display: "flex", gap: 10, alignItems: "center", marginBottom: 12 }}>
            <Pill color="#C53030" bg="#FBEAEA">
              {c.prohibited.pill(g.he)}
            </Pill>
            <span className="c-muted">{g.p}</span>
          </div>
          <dl className="c-kv">
            {k.prohibited.reviewer_name && (
              <>
                <dt>{c.prohibited.reviewer}</dt>
                <dd>{k.prohibited.reviewer_name}</dd>
              </>
            )}
            {source && (
              <>
                <dt>{c.prohibited.source}</dt>
                <dd>{source.startsWith("ai_") ? c.prohibited.sourceAi(reviewCopy.reason[source].he) : reviewCopy.reason[source].he}</dd>
              </>
            )}
            <dt>{c.prohibited.happened}</dt>
            <dd>{c.prohibited.happenedValue(k.target_kind ?? "user", k.prohibited.copies)}</dd>
          </dl>
          <div className="c-lock" style={{ marginTop: 14 }}>
            <Icon name="lock" />
            <span>
              <b>{c.prohibited.lock}</b> {c.prohibited.lockRest}
            </span>
          </div>
        </div>
        {content && (
          <Card icon="file" title={content.kind === "post" ? c.prohibited.post : c.targets[content.kind]} small={contentSmall}>
            {authored}
            {chips()}
          </Card>
        )}
        <div style={{ flex: 1 }} />
        {decBar}
      </>
    );
    side = (
      <>
        {subjectCard}
        {k.subject && (
          <Card icon="gavel" title={c.prohibited.proposal}>
            <div className="c-ladder">
              {ladder.map((s, i) => (
                <span key={s} className={i < at ? "past" : i === at ? "next" : undefined}>
                  <b>{c.ladderShort[s]}</b>
                  {i + 1}
                </span>
              ))}
            </div>
            <p className="c-muted" style={{ margin: "10px 0 0" }}>
              {c.prohibited.proposalText(c.strikes(strikes), c.ordinal(strikes + 1), c.penalties[k.subject.ladder_proposal])}
            </p>
          </Card>
        )}
      </>
    );
  } else if (k.kind === "abuse_pattern" && k.pattern) {
    // Lab aCasePattern (fork 21). Warn is a false_reporting ladder offense, always through
    // the penalty dialog: the proposal preselected, lower with a reason, a ban with the typed name.
    const fr = k.pattern_false_reporting;
    main = (
      <>
        <PatternView p={k.pattern as AbusePattern} reports={k.pattern_reports ?? []} pending={k.pattern_reports_pending ?? 0} />
        <div className="c-decbar">
          <Button icon="check" disabled={!canAct} onClick={() => void decide({ type: "dismiss" })}>
            {c.decide.dismiss}
          </Button>
          <Button icon="alert" disabled={!canAct || !k.subject} onClick={() => setDialog("penalty")}>
            {c.pattern.warn}
          </Button>
          <span className="sp" />
          <Button variant="pri" icon="gavel" disabled={!canAct || !k.subject} onClick={() => void decide({ type: "false_report" })}>
            {c.pattern.falseCase}
          </Button>
        </div>
      </>
    );
    side = (
      <>
        {subjectCard}
        {fr && (
          <Card icon="flag" title={c.rules.false_reporting}>
            <dl className="c-kv">
              <dt>{c.user.openCases}</dt>
              <dd>{fr.open_cases}</dd>
              <dt>{c.case.activeStrikes}</dt>
              <dd>{fr.active_strikes}</dd>
            </dl>
          </Card>
        )}
      </>
    );
  } else {
    main = (
      <>
        <Card icon={CONTENT_ICON[content?.kind ?? ""] ?? "user"} title={c.case.reported} small={contentSmall}>
          {content ? authored : <div className="c-muted">{c.case.userTarget}</div>}
          {chips()}
        </Card>
        {reportCard}
        <div style={{ flex: 1 }} />
        {decBar}
      </>
    );
    side = (
      <>
        {subjectCard}
        <Card icon="history" title={c.case.thisCase}>
          <div className="c-muted">
            {c.case.openedFrom[k.kind]} · {when(k.created_at, now)}
            {mine && me?.display_name && (
              <>
                <br />
                {c.case.takenBy(me.display_name)}
              </>
            )}
            {k.media_waiting > 0 && (
              <>
                <br />
                {c.case.waiting(k.media_waiting)}
              </>
            )}
          </div>
        </Card>
      </>
    );
  }

  return (
    <AdminShell
      nav="cases"
      crumb={<Crumb k={k} />}
      topRight={topRight}
      overlay={
        <>
          {overlay}
          {toastEl(toast)}
        </>
      }
    >
      <div className="c-cols">
        <div className="c-colmain">
          {restored}
          {main}
        </div>
        <div className="c-colside">{side}</div>
      </div>
    </AdminShell>
  );
}

const toastEl = (text: string | null) =>
  text && (
    <div className="c-toastc" role="status">
      {text}
    </div>
  );

/** Where a post or comment lives (lab: "תגובה בפוסט ציבורי של משה רוזנברג", "קבוצה · שכונת רמות"). */
function where(content: NonNullable<AdminCase["content"]>): string {
  const x = content.context;
  if (!x?.audience) return c.targets[content.kind];
  if (content.kind === "comment") return c.commentIn(c.postIn[x.audience], x.post_author_name);
  return c.postWhere[x.audience](x.group_name ?? "");
}

/** Earlier decisions: one in full ("אזהרה · ספאם · 14.10.2026"), several short ("אזהרה 02.10 · השעיה 24 שעות 28.10"). */
function pastText(list: NonNullable<AdminCase["subject"]>["last_decisions"]): string {
  if (list.length === 0) return c.case.none;
  if (list.length === 1) {
    const [d] = list;
    return [c.penalties[d!.penalty_type], d!.rule_key && c.rules[d!.rule_key], dmy(d!.created_at)].filter(Boolean).join(" · ");
  }
  return [...list].reverse().map((d) => `${c.penalties[d.penalty_type]} ${dm(d.created_at)}`).join(" · ");
}

/** Subject summary from case_get: strikes, earlier decisions, reports on them (numbers, never lists). */
function SubjectCard({ k, now }: { k: AdminCase; now: number }) {
  const s = k.subject!;
  return (
    <div className="c-card">
      <h3>
        <Icon name="user" />
        {c.case.subject}
        <span className="sp" />
        {k.subject_user_id && (
          <Link className="c-btn ghost sm" to={`/admin/users/${k.subject_user_id}`}>
            <Icon name="external" />
            {c.case.userPage}
          </Link>
        )}
      </h3>
      <div style={{ display: "flex", gap: 12, alignItems: "center", marginBottom: 14 }}>
        <Avatar name={s.display_name} size={44} />
        <div>
          <b style={{ fontSize: 16 }}>{s.display_name}</b>
          <div className="c-muted">{c.case.memberSince(monthYear(s.created_at))}</div>
        </div>
        <span style={{ flex: 1 }} />
        <StatusPill state={accountState(s.account_status, s.suspended_until, now)} until={s.suspended_until} />
      </div>
      <dl className="c-kv">
        <dt>{c.case.activeStrikes}</dt>
        <dd>
          <b>{s.active_strikes}</b>
          {s.next_strike_expiry && ` · ${c.case.nextExpiry(dmy(s.next_strike_expiry))}`}
        </dd>
        <dt>{c.case.past}</dt>
        <dd>{pastText(s.last_decisions)}</dd>
        <dt>{c.case.reportsOn}</dt>
        <dd>{c.case.reportsOnValue(s.reports_90d.received, s.reports_90d.received_upheld)}</dd>
      </dl>
    </div>
  );
}

/** Lab aCaseMessage (fork 25): text only, media as chips, the other party anonymous. */
function Transcript({
  chat,
  failed,
  name,
  canExpand,
  onRetry,
  onMore,
}: {
  chat: MessageContext | null;
  failed: boolean;
  name: string;
  canExpand: boolean;
  onRetry: () => void;
  onMore: () => void;
}) {
  const msgs = chat?.messages ?? [];
  const x = c.transcript;
  return (
    <div className="c-card" style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0 }}>
      <h3>
        <Icon name="msg" />
        {x.title}
        <span className="sp" />
        {chat && <small>{x.shown(msgs.length)}</small>}
      </h3>
      {failed && !chat && (
        <div className="c-banner red" role="alert">
          <Icon name="wifi" />
          <span>{x.failed}</span>
          <span className="sp" />
          <Button small icon="refresh" onClick={onRetry}>
            {c.error.retry}
          </Button>
        </div>
      )}
      {chat?.has_more && canExpand && (
        <div style={{ display: "flex", justifyContent: "center", marginBottom: 8 }}>
          <Button small icon="up" onClick={onMore}>
            {x.more}
          </Button>
        </div>
      )}
      <div className="c-chat" style={{ overflow: "auto" }}>
        {msgs.map((m, i) => {
          const prev = msgs[i - 1];
          const them = m.from === "other" ? " them" : "";
          const sameDay = prev && new Date(prev.created_at).toDateString() === new Date(m.created_at).toDateString();
          const time = sameDay ? hm(m.created_at) : `${dm(m.created_at)} ${hm(m.created_at)}`;
          const stamp = <small>{m.reported ? `${time} · ${x.reported}` : time}</small>;
          return (
            <div key={m.id ?? i} style={{ display: "contents" }}>
              {prev?.from !== m.from && <span className={`c-who${them}`}>{m.from === "other" ? x.other : name}</span>}
              {(m.text || m.media.length === 0) && (
                <div className={`c-msg${them}${m.reported ? " rep" : ""}`}>
                  {m.text ?? <span className="c-mute">{x.deleted}</span>}
                  {m.deleted_by_owner && <small>{x.deletedByOwner}</small>}
                  {m.media.length === 0 && stamp}
                </div>
              )}
              {m.media.map((chip, j) => (
                <div key={chip.id} className={`c-msg${them}`}>
                  <span className="c-mchip" style={{ height: 28 }}>
                    <Icon name="image" />
                    {c.chip.media} · {chip.removed ? c.chip.removed : c.chip.separately}
                  </span>
                  {j === m.media.length - 1 && stamp}
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Lab aCaseAppeal (fork 7): any admin decides, the original decider included; a permanent ban needs a senior admin. */
function AppealView({
  k,
  live,
  busy,
  banner,
  subjectCard,
  onDecide,
  onNote,
}: {
  k: AdminCase;
  live: boolean;
  busy: boolean;
  banner: ReactNode;
  subjectCard: ReactNode;
  onDecide: (o: AppealOutcome, reducedTo: (typeof DEFAULT_LADDER)[number] | null, note: string | null) => void;
  /** A note on a case someone holds; resolves true when saved. */
  onNote: (text: string) => Promise<boolean>;
}) {
  const { preset } = useAdmin();
  const me = useSession().state?.me;
  const a = k.appeal!;
  const x = c.appeal;
  const [outcome, setOutcome] = useState<AppealOutcome | null>(preset?.appeal?.outcome ?? null);
  const [note, setNote] = useState(preset?.appeal?.note ?? "");
  const actor: StaffActor | null = me?.role
    ? { userId: "", role: me.role, active: me.active, aal: me.aal, reviewEntryAcknowledged: me.review_entered }
    : null;
  // Defence in depth: appeal_decide refuses too (42501).
  const locked = !actor || !canDecideAppeal(actor, a.penalty_type);
  const at = DEFAULT_LADDER.indexOf(a.penalty_type as (typeof DEFAULT_LADDER)[number]);
  const reducedTo = at > 0 ? DEFAULT_LADDER[at - 1]! : null;
  const direct = !!a.rule_key && a.rule_key in DIRECT_PENALTIES;
  const ok = !!outcome && !locked && live && !busy && (outcome !== "reduce" || !!reducedTo);
  const dim = locked ? { opacity: 0.45, pointerEvents: "none" as const } : undefined;
  // A plain admin on a ban appeal may still leave a note (lab: "אפשר לעיין בתיק ולהוסיף הערה").
  const noteOk = locked && k.taken && k.status !== "resolved" && !busy && note.trim().length > 0 && note.trim().length <= 1000;

  return (
    <div className="c-cols">
      <div className="c-colmain">
        {banner}
        <Card icon="gavel" title={x.original} small={x.decidedBy(a.decided_by_name, dmy(a.decided_at))}>
          <dl className="c-kv">
            <dt>{x.penalty}</dt>
            <dd>
              <b>{c.penalties[a.penalty_type]}</b>
              {a.ends_at && a.penalty_type !== "permanent_ban" && ` · ${x.until(dmy(a.ends_at))}`}
            </dd>
            <dt>{x.rule}</dt>
            <dd>{[a.rule_key && c.rules[a.rule_key], direct && x.direct].filter(Boolean).join(" · ")}</dd>
            {a.content_ref?.excerpt && (
              <>
                <dt>{x.content}</dt>
                <dd className="c-quote">"{a.content_ref.excerpt}"</dd>
              </>
            )}
          </dl>
        </Card>
        {/* A system-opened case (restored media) carries no user appeal text. */}
        {!k.pattern?.system && (
          <Card icon="msg" title={x.userAppeal} small={dmy(k.created_at)}>
            <p className="c-quote" style={{ margin: 0 }}>
              "{a.note}"
            </p>
          </Card>
        )}
        <Card icon="check" title={x.decision}>
          {locked && (
            <div className="c-banner red" style={{ marginBottom: 12 }}>
              <Icon name="lock" />
              <span>{x.senior}</span>
            </div>
          )}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 10, ...dim }}>
            <Radio name="outcome" checked={outcome === "uphold"} onChange={() => setOutcome("uphold")} title={x.uphold} description={x.upholdD} />
            <Radio
              name="outcome"
              checked={outcome === "reduce"}
              onChange={() => reducedTo && setOutcome("reduce")}
              title={x.reduce}
              description={reducedTo ? x.reduceD(c.penalties[reducedTo], c.penalties[a.penalty_type]) : undefined}
            />
            <Radio name="outcome" checked={outcome === "overturn"} onChange={() => setOutcome("overturn")} title={x.overturn} description={x.overturnD} />
          </div>
          <div style={{ marginTop: 12 }}>
            <Field multiline label={x.note} value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} />
          </div>
          {k.notes.length > 0 && (
            <div style={{ marginTop: 14, paddingTop: 14, borderTop: "1px solid #E9ECF7" }}>
              <b style={{ fontSize: 14 }}>{x.notes}</b>
              {k.notes.map((n, i) => (
                <div key={i} style={{ marginTop: 8 }}>
                  <div className="c-muted">{x.noteBy(n.by_name ?? "", `${dmy(n.at)} ${hm(n.at)}`)}</div>
                  <p className="c-quote" style={{ margin: "4px 0 0" }}>
                    {n.text}
                  </p>
                </div>
              ))}
            </div>
          )}
        </Card>
        <div className="c-decbar">
          <span className="c-muted">{x.footer}</span>
          <span className="sp" />
          {locked ? (
            <Button variant="pri" icon="check" disabled={!noteOk} onClick={() => noteOk && void onNote(note.trim()).then((saved) => saved && setNote(""))}>
              {x.saveNote}
            </Button>
          ) : (
            <Button
              variant="pri"
              icon="check"
              disabled={!ok}
              onClick={() => ok && onDecide(outcome!, outcome === "reduce" ? reducedTo : null, note.trim() || null)}
            >
              {x.save}
            </Button>
          )}
        </div>
      </div>
      <div className="c-colside">{subjectCard}</div>
    </div>
  );
}

/** Lab aCasePattern: the numbers against their thresholds, then the reports filed and what came of them. */
function PatternView({ p, reports, pending }: { p: AbusePattern; reports: PatternReport[]; pending: number }) {
  const t = p.thresholds;
  const ratio = pct(p.dismissed_ratio);
  const tile = (label: string, value: string | number, hot: boolean, note?: string) => (
    <div className={`c-tile${hot ? " amb" : ""}`}>
      <span>{label}</span>
      <b>{value}</b>
      {note && <em>{note}</em>}
    </div>
  );
  return (
    <>
      <div className="c-banner red" style={{ background: "#FBF3E2", color: "#8A5A0B" }}>
        <Icon name="info" />
        <span>{c.pattern.banner}</span>
      </div>
      <div className="c-tiles" style={{ gridTemplateColumns: "repeat(4,1fr)" }}>
        {tile(c.pattern.filed(p.window_days), p.reports_filed, p.reports_filed >= t.reports_filed_min, c.pattern.threshold(String(t.reports_filed_min)))}
        {tile(
          c.pattern.dismissed,
          ratio === null ? "—" : `${ratio}%`,
          p.dismissed_ratio !== null && p.dismissed_ratio >= t.dismissed_ratio_min && p.reports_dismissed + p.reports_upheld >= t.decided_min,
          c.pattern.threshold(`${pct(t.dismissed_ratio_min)}%`)
        )}
        {tile(c.pattern.users, p.users_reported, false, p.top_user_reports ? c.pattern.topUser(p.top_user_reports) : undefined)}
        {tile(c.pattern.upheld, p.reports_upheld, false)}
      </div>
      <Table columns={[c.pattern.columns.date, c.pattern.columns.whom, c.pattern.columns.category, c.pattern.columns.outcome]}>
        {reports.map((r, i) => (
          <tr key={i}>
            <td>{`${r.day.slice(8, 10)}.${r.day.slice(5, 7)}`}</td>
            <td>
              <b>{r.target_name ?? "—"}</b>
            </td>
            <td>{c.categories[r.category] ?? r.category}</td>
            <td>{c.pattern.outcomes[r.outcome]}</td>
          </tr>
        ))}
      </Table>
      {pending > 0 && <p className="c-muted">{c.pattern.pending(pending)}</p>}
    </>
  );
}

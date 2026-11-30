import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { CONTENT_GROUPS, type ContentGroup, type ContentLevels } from "@safeplace/visibility-policy";
import {
  ReviewError,
  type AiLevels,
  type DecideResult,
  type Decision,
  type ProhibitedGroup,
  type ReviewTask,
  type SkipReason,
} from "../../api/review";
import { Button } from "../../components/Button";
import { Dialog } from "../../components/Dialog";
import { Empty } from "../../components/Empty";
import { Radio } from "../../components/Field";
import { Icon } from "../../components/Icon";
import { LevelPicker, type Levels } from "../../components/LevelPicker";
import { MediaFrame } from "../../components/MediaFrame";
import { Pill, SlaPill } from "../../components/Pill";
import { reviewCopy as c } from "../../copy/review";
import { clock, ContextLabel, dueText, LanePill, ReviewShell, useNow, useReview } from "./context";

/** Press-and-hold time to reveal a "possibly graphic" image (fork 8). */
const HOLD_MS = 1000;
const FEEDBACK_SECONDS = 4;
const PROHIBITED: readonly ProhibitedGroup[] = ["sex", "violence", "religion"];
const SKIP_REASONS = Object.keys(c.skipDialog.reasons) as SkipReason[];

type DialogKind = "prohibited" | "skip" | "feedback";

/** `/review/task/:id`; keyed by id so every task starts from a clean state. */
export function TaskRoute() {
  const { id = "" } = useParams();
  return <TaskPage key={id} id={id} />;
}

const Crumb = ({ label }: { label: string }) => (
  <>
    <Link to="/review">
      <Icon name="chevl" />
      {c.task.crumb}
    </Link>{" "}
    <b>· {label}</b>
  </>
);

/** Lab `rTask` and its states: revealed, graphic, multi, prohibited, skip, feedback, lock expired, error. */
function TaskPage({ id }: { id: string }) {
  const { api, preset } = useReview();
  const navigate = useNavigate();
  const now = useNow();
  const [task, setTask] = useState<ReviewTask | null>(null);
  const [failed, setFailed] = useState(false);
  const [levels, setLevels] = useState<Levels>(preset?.levels ?? {});
  const [focus, setFocus] = useState<ContentGroup>(preset?.focus ?? "sex");
  const [revealed, setRevealed] = useState(!!preset?.revealed);
  const [colour, setColour] = useState(!!preset?.colour);
  const [dialog, setDialog] = useState<DialogKind | null>(preset?.feedback ? "feedback" : (preset?.dialog ?? null));
  // The saved levels travel with the result, so the dialog shows exactly what was submitted.
  const [feedback, setFeedback] = useState<{ result: DecideResult; levels: Levels } | null>(
    preset?.feedback ? { result: preset.feedback, levels: preset.levels ?? {} } : null
  );
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState(false);
  const [src, setSrc] = useState<string | null>(null);
  /** Bumped to request a fresh media URL (expired ticket, retry). */
  const [ticket, setTicket] = useState(0);
  const retried = useRef(false);
  const [holding, setHolding] = useState(false);
  const hold = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // Opening a task you hold continues it; otherwise it claims (a lapsed or never-made claim).
  const load = useCallback(async () => {
    setFailed(false);
    try {
      let t: ReviewTask;
      try {
        t = await api.get(id);
      } catch (e) {
        if (!(e instanceof ReviewError) || (e.code !== "not_claimed" && e.code !== "claim_expired")) throw e;
        await api.claim(id);
        t = await api.get(id);
      }
      setTask(t);
    } catch {
      setFailed(true);
    }
  }, [api, id]);
  useEffect(() => void load(), [load]);

  const mediaId = task?.media[0]?.id;
  const expired = !task?.claimedUntil || Date.parse(task.claimedUntil) <= now;
  const live = !!task && !expired;
  const graphic = task?.reason === "ai_refusal" || task?.reason === "ai_prohibited_content";
  const complete = CONTENT_GROUPS.every((g) => levels[g] !== undefined);
  // Dialogs sit over the buttons and the key handler is off while one is open.
  const canAct = live && !busy;

  // Whenever the URL goes, the image goes back to blurred and grayscale: a re-claim or
  // retry must pass the reveal (and its audit row, and the graphic hold) again.
  const dropMedia = () => {
    setSrc(null);
    setRevealed(false);
    setColour(false);
  };
  // Media only under a live claim; the URL is dropped on leave and when the lock lapses.
  useEffect(() => {
    if (!live || !mediaId) return;
    let on = true;
    api.mediaUrl(task!.id, mediaId).then(
      (u) => on && setSrc(u),
      () => {
        if (!on) return;
        dropMedia();
        setFailed(true);
      }
    );
    return () => {
      on = false;
      dropMedia();
    };
  }, [api, live, task?.id, mediaId, ticket]);
  const retryMedia = () => {
    retried.current = false;
    setTicket((n) => n + 1);
  };

  useEffect(() => () => clearTimeout(hold.current), []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(false), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const fail = (e: unknown) => {
    const code = e instanceof ReviewError ? e.code : "network";
    if (code === "network") setToast(true);
    else if (code === "not_claimed" || code === "claim_expired" || code === "claimed_by_other")
      setTask((t) => t && { ...t, claimedUntil: null });
    else setFailed(true);
  };

  const toggleReveal = async () => {
    if (!task || !mediaId) return;
    if (revealed) return setRevealed(false);
    try {
      await api.logReveal(task.id, mediaId, "reveal");
      setRevealed(true);
    } catch (e) {
      fail(e);
    }
  };
  const toggleColour = async () => {
    if (!task || !mediaId) return;
    if (colour) return setColour(false);
    try {
      await api.logReveal(task.id, mediaId, "colour");
      setColour(true);
    } catch (e) {
      fail(e);
    }
  };
  const startHold = () => {
    if (hold.current) return;
    setHolding(true);
    hold.current = setTimeout(() => {
      hold.current = undefined;
      setHolding(false);
      void toggleReveal();
    }, HOLD_MS);
  };
  const endHold = () => {
    clearTimeout(hold.current);
    hold.current = undefined;
    setHolding(false);
  };

  /** After a decision or skip: the next image of the same post that is mine or claimable, else the list. */
  const advance = async () => {
    const next = [...(task?.siblings ?? [])].sort((a, b) => a.position - b.position);
    for (const s of next) {
      if (s.mediaId === mediaId || !s.taskId || (s.state !== "mine" && s.state !== "claimable")) continue;
      try {
        if (s.state === "claimable") await api.claim(s.taskId);
        return navigate(`/review/task/${s.taskId}`);
      } catch {
        // Taken meanwhile: try the next one.
      }
    }
    navigate("/review");
  };

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } catch (e) {
      setDialog(null);
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  const decide = (d: Decision) =>
    run(async () => {
      const r = await api.decide(task!.id, d);
      if (r.ai_levels && "levels" in d) {
        setFeedback({ result: r, levels: d.levels as Levels }); // built from Levels in submit()
        setDialog("feedback");
      } else await advance();
    });
  const submit = () => complete && canAct && void decide({ levels: levels as ContentLevels });
  const skip = (reason: SkipReason) =>
    run(async () => {
      await api.skip(task!.id, reason);
      await advance();
    });
  const release = () => void api.release(id).catch(() => {}).finally(() => navigate("/review"));
  const reclaim = () =>
    api.claim(id).then((until) => {
      setTask((t) => t && { ...t, claimedUntil: until });
      retried.current = false;
    }, fail);

  // Keyboard map (plan §5.1). Letters by physical key, so the Hebrew layout works too.
  useEffect(() => {
    if (!task || dialog) return;
    const down = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement;
      if (target.closest?.("input, textarea")) return;
      if (/^[012]$/.test(e.key)) {
        if (canAct) setLevels((l) => ({ ...l, [focus]: Number(e.key) }));
      } else if (e.code === "KeyR") {
        if (!e.repeat) void (graphic && !revealed ? startHold() : toggleReveal());
      } else if (e.code === "KeyC") {
        if (!e.repeat) void toggleColour();
      } else if (e.key === "Enter") {
        if (target.closest?.("button, a")) return;
        submit();
      } else if (e.code === "KeyS") {
        if (canAct) setDialog("skip");
      } else if (e.code === "KeyP") {
        if (canAct) setDialog("prohibited");
      } else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  });
  // Releasing R always ends a hold, dialog or not; opening a dialog ends it too.
  useEffect(() => {
    const up = (e: KeyboardEvent) => e.code === "KeyR" && endHold();
    window.addEventListener("keyup", up);
    return () => window.removeEventListener("keyup", up);
  }, []);
  useEffect(() => {
    if (dialog) endHold();
  }, [dialog]);

  if (failed || !task) {
    return (
      <ReviewShell nav="tasks" crumb={<Crumb label={c.task.crumbTask} />} topRight="">
        {failed && (
          <Empty icon="wifi" tone="dng" title={c.error.heading} body={c.error.body}>
            <div style={{ display: "flex", gap: 10, marginTop: 6 }}>
              <Button
                variant="pri"
                icon="refresh"
                onClick={() => {
                  retryMedia();
                  void load();
                }}
              >
                {c.error.retry}
              </Button>
              <Button onClick={() => navigate("/review")}>{c.error.back}</Button>
            </div>
          </Empty>
        )}
      </ReviewShell>
    );
  }

  const siblings = [...task.siblings].sort((a, b) => a.position - b.position);
  const multi = siblings.length > 1;
  const index = siblings.findIndex((s) => s.mediaId === mediaId) + 1;
  const holdReveal = graphic && !revealed;
  const close = () => setDialog(null);

  const overlay =
    dialog === "prohibited" ? (
      <ProhibitedDialog busy={busy} initial={preset?.prohibited} onClose={close} onConfirm={(g) => void decide({ prohibited: g })} />
    ) : dialog === "skip" ? (
      <SkipDialog busy={busy} initial={preset?.skipReason} onClose={close} onConfirm={(r) => void skip(r)} />
    ) : dialog === "feedback" && feedback?.result.ai_levels ? (
      <FeedbackDialog
        levels={feedback.levels}
        ai={feedback.result.ai_levels}
        copies={feedback.result.copies}
        onNext={() => void advance()}
        onBack={() => navigate("/review")}
      />
    ) : null;

  return (
    <ReviewShell
      nav="tasks"
      crumb={<Crumb label={c.reason[task.reason].he} />}
      topRight={
        <>
          <span className={`c-timer${expired ? " late" : ""}`}>
            <Icon name="clock" />
            {expired ? c.task.lockGone : c.task.claimedFor(clock(Date.parse(task.claimedUntil!) - now))}
          </span>
          <Button variant="ghost" small onClick={release}>
            {c.task.release}
          </Button>
        </>
      }
      overlay={
        <>
          {overlay}
          {toast && (
            <div className="c-toastc" role="status">
              {c.task.actionFailed}
            </div>
          )}
        </>
      }
    >
      <div className="c-task">
        <div className="c-dec">
          {expired && (
            <div className="c-banner red" role="alert">
              <Icon name="timer" />
              <span>{c.task.lockBanner}</span>
              <span className="sp" />
              <Button variant="pri" small onClick={() => void reclaim()}>
                {c.task.reclaim}
              </Button>
            </div>
          )}
          <ContextCard task={task} now={now} />
          {task.aiLevels && <AiCard levels={task.aiLevels} />}
          <div className="c-card" style={{ padding: "18px 20px", opacity: expired ? 0.5 : undefined }}>
            <h3>
              <Icon name="sliders" />
              {multi ? c.task.decisionFor(index) : c.task.decision}
            </h3>
            <LevelPicker
              value={levels}
              focus={focus}
              disabled={!canAct}
              onFocus={setFocus}
              onChange={(g, n) => setLevels((l) => ({ ...l, [g]: n }))}
            />
            <div className="c-rule" style={{ marginTop: 14 }}>
              <Icon name="info" />
              {c.task.rule}
            </div>
          </div>
          <div className="c-actions">
            <Button variant="pri" icon="check" kbd="↵" disabled={!complete || !canAct} onClick={submit}>
              {c.task.save}
            </Button>
            <Button variant="dng-o" icon="ban" kbd="P" disabled={!canAct} onClick={() => setDialog("prohibited")}>
              {c.task.prohibited}
            </Button>
            <span className="sp" />
            <Button variant="ghost" icon="skip" kbd="S" disabled={!canAct} onClick={() => setDialog("skip")}>
              {c.task.skip}
            </Button>
          </div>
        </div>
        <div className="c-mediaPane">
          {multi && (
            <div className="c-tools">
              <span style={{ fontWeight: 700 }}>{c.task.imageOf(index, siblings.length)}</span>
              <span className="sp" />
              {/* Numbers, never previews (lab rTaskMulti). */}
              <span className="c-thumbs">
                {siblings.map((s, i) => {
                  const current = s.mediaId === mediaId;
                  const done = !current && s.state === "decided";
                  return (
                    <span key={s.mediaId} className={current ? "on" : done ? "done" : undefined}>
                      {done ? <Icon name="check" size={16} /> : i + 1}
                    </span>
                  );
                })}
              </span>
            </div>
          )}
          <MediaFrame
            src={src}
            revealed={revealed}
            colour={colour}
            graphic={graphic}
            onError={() => {
              // One fresh ticket (it lives 60 s), then the error screen.
              if (!retried.current) {
                retried.current = true;
                setTicket((n) => n + 1);
              } else {
                dropMedia();
                setFailed(true);
              }
            }}
          />
          <div className="c-tools">
            <Button
              variant={revealed ? "sec" : "pri"}
              icon={revealed ? "eyeoff" : "eye"}
              kbd="R"
              className={holding ? "holding" : undefined}
              onClick={holdReveal ? undefined : () => void toggleReveal()}
              onPointerDown={holdReveal ? startHold : undefined}
              onPointerUp={endHold}
              onPointerLeave={endHold}
            >
              {revealed ? c.task.blur : c.task.reveal}
            </Button>
            <Button icon="palette" kbd="C" onClick={() => void toggleColour()}>
              {c.task.colour}
            </Button>
            <span className="sp" />
            <span className="c-muted" style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
              <Icon name="keyboard" />
              {c.task.legend}
            </span>
          </div>
        </div>
      </div>
    </ReviewShell>
  );
}

function Row({ k, cls, flex, children }: { k: string; cls?: string; flex?: boolean; children: ReactNode }) {
  return (
    <div className="row">
      <span className="k">{k}</span>
      <span className={cls ? `v ${cls}` : "v"} style={flex ? { display: "inline-flex" } : undefined}>
        {children}
      </span>
    </div>
  );
}

/** Reason, where posted, text and report: text yes, identity no (fork 10). */
function ContextCard({ task, now }: { task: ReviewTask; now: number }) {
  const x = c.task.ctx;
  const privateCtx = task.contextKind === "family" || task.contextKind === "message" || task.commentOn === "family";
  const category = task.reportCategory ? c.category[task.reportCategory] : undefined;
  return (
    <div className="c-card" style={{ padding: "18px 20px" }}>
      <h3>
        <LanePill lane={task.lane} />
        <span>{c.reason[task.reason].he}</span>
        <span className="sp" />
        {/* review_get has no created_at, so the pill cannot show "at risk" here. */}
        <SlaPill state={Date.parse(task.slaDueAt) <= now ? "late" : "ok"}>{dueText(task.slaDueAt, now)}</SlaPill>
      </h3>
      <p className="c-muted" style={{ margin: "0 0 12px" }}>
        {c.reason[task.reason].why}
      </p>
      <div className="c-ctx">
        <Row k={x.postedIn} flex>
          <ContextLabel kind={task.contextKind} group={task.groupName} commentOn={task.commentOn}>
            {privateCtx && (
              <Pill color="#5A6488" bg="#E9ECF7" icon="lock">
                {x.private}
              </Pill>
            )}
          </ContextLabel>
        </Row>
        <Row k={x.uploader}>{x.user(task.uploaderLabel)}</Row>
        {task.text ? (
          <Row k={task.contextKind === "comment" ? x.commentText : x.postText} cls="c-quote">
            {task.text}
          </Row>
        ) : (
          <Row k={x.text} cls="c-mute">
            {task.contextKind === "message" ? x.messageTextHidden : x.noText}
          </Row>
        )}
        {category && (
          <Row k={x.category}>
            <b>{category}</b>
          </Row>
        )}
        {task.reporterNote && (
          <Row k={x.reporterNote} cls="c-quote">
            "{task.reporterNote}" {task.reporterLabel && <span className="c-mute">— {x.user(task.reporterLabel)}</span>}
          </Row>
        )}
        {task.uploaderNote && (
          <Row k={x.uploaderNote} cls="c-quote">
            "{task.uploaderNote}"
          </Row>
        )}
        {task.isAppeal && !task.aiLevels && (
          <Row k={x.current}>
            <span className="c-mute">{x.afterDecision}</span>
          </Row>
        )}
      </div>
    </div>
  );
}

const aiValue = (v: AiLevels[ContentGroup]) => (v === undefined || v === "uncertain" ? null : v);

/** AI-answer mode `shown` only (fork 9). */
function AiCard({ levels }: { levels: AiLevels }) {
  return (
    <div className="c-card" style={{ padding: "16px 18px" }}>
      <h3>
        <Icon name="cpu" />
        {c.task.ai.title}
        <span className="sp" />
        <small>{c.task.ai.note}</small>
      </h3>
      <div className="c-ai">
        {CONTENT_GROUPS.map((g) => {
          const v = aiValue(levels[g]);
          return (
            <span key={g} className={v === null ? "q" : undefined}>
              <b>{v ?? "?"}</b>
              {v === null ? `${c.groups[g].he} · ${c.task.ai.unsure}` : c.groups[g].he}
            </span>
          );
        })}
      </div>
    </div>
  );
}

function ProhibitedDialog({
  busy,
  initial,
  onClose,
  onConfirm,
}: {
  busy: boolean;
  initial?: ProhibitedGroup;
  onClose: () => void;
  onConfirm: (g: ProhibitedGroup) => void;
}) {
  const d = c.prohibitedDialog;
  const [group, setGroup] = useState<ProhibitedGroup | null>(initial ?? null);
  return (
    <Dialog
      title={d.title}
      icon="ban"
      tone="dng"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {d.cancel}
          </Button>
          <Button variant="dng" icon="ban" disabled={!group || busy} onClick={() => group && onConfirm(group)}>
            {d.confirm}
          </Button>
        </>
      }
    >
      <p>{d.body}</p>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {PROHIBITED.map((g) => (
          <Radio
            key={g}
            name="prohibited"
            danger
            checked={group === g}
            onChange={() => setGroup(g)}
            title={d.option(c.groups[g].he)}
            description={c.groups[g].p}
          />
        ))}
      </div>
    </Dialog>
  );
}

function SkipDialog({
  busy,
  initial,
  onClose,
  onConfirm,
}: {
  busy: boolean;
  initial?: SkipReason;
  onClose: () => void;
  onConfirm: (r: SkipReason) => void;
}) {
  const d = c.skipDialog;
  const [reason, setReason] = useState<SkipReason | null>(initial ?? null);
  return (
    <Dialog
      title={d.title}
      icon="skip"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {d.cancel}
          </Button>
          <Button variant="pri" icon="skip" disabled={!reason || busy} onClick={() => reason && onConfirm(reason)}>
            {d.confirm}
          </Button>
        </>
      }
    >
      <p>{d.body}</p>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {SKIP_REASONS.map((r) => (
          <Radio
            key={r}
            name="skip"
            checked={reason === r}
            onChange={() => setReason(r)}
            title={d.reasons[r].t}
            description={d.reasons[r].d}
          />
        ))}
      </div>
    </Dialog>
  );
}

/** `blind_then_feedback`: the AI's answer after saving, then auto-advance (fork 9). No score is shown. */
function FeedbackDialog({
  levels,
  ai,
  copies,
  onNext,
  onBack,
}: {
  levels: Levels;
  ai: AiLevels;
  copies: number;
  onNext: () => void;
  onBack: () => void;
}) {
  const f = c.feedback;
  const [left, setLeft] = useState(FEEDBACK_SECONDS);
  useEffect(() => {
    if (left <= 0) return onNext();
    const t = setTimeout(() => setLeft(left - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);
  return (
    <Dialog title={f.title} icon="check" tone="ok" light onClose={onBack}>
      <table className="c-table">
        <thead>
          <tr>
            <th>{f.cols.group}</th>
            <th>{f.cols.mine}</th>
            <th>{f.cols.ai}</th>
          </tr>
        </thead>
        <tbody>
          {CONTENT_GROUPS.map((g) => {
            const v = aiValue(ai[g]);
            return (
              <tr key={g}>
                <td>
                  <b>{c.groups[g].he}</b>
                </td>
                <td className="num">{levels[g]}</td>
                <td className="num" style={v === null ? { color: "#B7791F" } : undefined}>
                  {v ?? c.task.ai.unsure}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {copies > 0 && <p style={{ fontSize: 13.5 }}>{f.copies(copies)}</p>}
      <div className="foot" style={{ justifyContent: "space-between" }}>
        <span className="c-muted">{f.next(Math.max(left, 0))}</span>
        <Button onClick={onBack}>{f.back}</Button>
      </div>
    </Dialog>
  );
}

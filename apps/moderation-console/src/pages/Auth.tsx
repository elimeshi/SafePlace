import { useEffect, useRef, useState, type ReactNode } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import type { AuthError, TotpEnrollment } from "../api/session";
import { useSession, type SessionNotice } from "../auth/SessionContext";
import { AUTH_PATH, returnPath } from "../auth/state";
import { Button } from "../components/Button";
import { Field } from "../components/Field";
import { Icon } from "../components/Icon";
import { Wordmark } from "../components/Shell";
import { authCopy } from "../copy/auth";

/** Lab `auth()`: the gradient ground and the centred card. */
function AuthCard({ onSubmit, children }: { onSubmit?: () => void; children: ReactNode }) {
  return (
    <div className="desk">
      <div className="c-auth">
        <form
          className="c-authcard"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            onSubmit?.();
          }}
        >
          <Wordmark />
          {children}
        </form>
      </div>
    </div>
  );
}

function ErrorLine({ code }: { code: AuthError | NonNullable<SessionNotice> }) {
  return (
    <div className="c-banner red" role="alert">
      {authCopy.errors[code]}
    </div>
  );
}

const digits = (v: string) => v.replace(/\D/g, "").slice(0, 6);

/** One form action at a time: a thrown error reads as "network", and busy always resets. */
function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AuthError | null>(null);
  const run = async (action: () => Promise<AuthError | null>, onError?: () => void) => {
    if (busy) return;
    setBusy(true);
    let err: AuthError | null;
    try {
      err = await action();
    } catch {
      err = "network";
    } finally {
      setBusy(false);
    }
    setError(err);
    if (err) onError?.();
  };
  return { busy, error, setError, run };
}

function Login() {
  const { api, refresh, notice } = useSession();
  const c = authCopy.login;
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const { busy, error, run } = useAction();

  const submit = () => {
    if (!email || !password) return;
    return run(async () => {
      const err = await api.signIn(email.trim(), password);
      if (!err) await refresh();
      return err;
    });
  };

  const shown = error ?? notice;
  return (
    <AuthCard onSubmit={submit}>
      <h2>{c.title}</h2>
      <p>{c.body}</p>
      {shown && <ErrorLine code={shown} />}
      <Field label={c.email} type="email" autoComplete="username" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
      <Field label={c.password} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
      <Button type="submit" variant="pri" disabled={busy || !email || !password}>
        {c.submit}
      </Button>
      <span className="c-hint">{c.forgot}</span>
    </AuthCard>
  );
}

/** Lab `.c-otp`: six boxes over one real input (paste and one-time-code autofill work). */
function OtpInput({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  const [focused, setFocused] = useState(true);
  return (
    <div className="c-otp">
      {Array.from({ length: 6 }, (_, i) => (
        <span key={i} className={focused && i === Math.min(value.length, 5) ? "focus" : undefined}>
          {value[i] ?? ""}
        </span>
      ))}
      <input
        aria-label={label}
        inputMode="numeric"
        autoComplete="one-time-code"
        autoFocus
        value={value}
        onChange={(e) => onChange(digits(e.target.value))}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
      />
    </div>
  );
}

function Mfa() {
  const { api, refresh } = useSession();
  const c = authCopy.mfa;
  const [code, setCode] = useState("");
  const { busy, error, run } = useAction();

  const submit = () => {
    if (code.length !== 6) return;
    return run(
      async () => {
        const err = await api.verifyTotp(code);
        if (!err) await refresh();
        return err;
      },
      () => setCode("")
    );
  };

  return (
    <AuthCard onSubmit={submit}>
      <h2>{c.title}</h2>
      <p>{c.body}</p>
      {error && <ErrorLine code={error} />}
      <OtpInput value={code} onChange={setCode} label={c.codeLabel} />
      <Button type="submit" variant="pri" disabled={busy || code.length !== 6}>
        {c.submit}
      </Button>
      <span className="c-hint">{c.lost}</span>
    </AuthCard>
  );
}

/** The lab's placeholder pattern (three finder squares plus noise); never a scannable code. */
function QrPlaceholder() {
  const finder = (x: number, y: number, a: number, b: number) =>
    x >= a && x < a + 7 && y >= b && y < b + 7 && !(x > a && x < a + 6 && y > b && y < b + 6 && !(x > a + 1 && x < a + 5 && y > b + 1 && y < b + 5));
  return (
    <div className="c-qr" aria-hidden="true">
      {Array.from({ length: 441 }, (_, i) => {
        const x = i % 21;
        const y = Math.floor(i / 21);
        const inFinderZone = (x < 8 && y < 8) || (x > 12 && y < 8) || (x < 8 && y > 12);
        const on = finder(x, y, 0, 0) || finder(x, y, 14, 0) || finder(x, y, 0, 14) || ((x * 7 + y * 13 + x * y) % 3 === 0 && !inFinderZone);
        return <i key={i} className={on ? "b" : undefined} />;
      })}
    </div>
  );
}

function Enroll() {
  const { api, refresh } = useSession();
  const c = authCopy.enroll;
  const [enrollment, setEnrollment] = useState<TotpEnrollment | null>(null);
  const [code, setCode] = useState("");
  const { busy, error, setError, run } = useAction();
  // One enrolment per mount: StrictMode re-runs the effect on the same instance, refs survive.
  const pending = useRef<Promise<TotpEnrollment> | null>(null);

  useEffect(() => {
    let live = true;
    pending.current ??= api.enrollTotp();
    pending.current.then(
      (e) => live && setEnrollment(e),
      () => {
        pending.current = null;
        if (live) setError("network");
      }
    );
    return () => {
      live = false;
    };
  }, [api, setError]);

  const submit = () => {
    if (!enrollment || code.length !== 6) return;
    return run(
      async () => {
        const err = await api.verifyTotp(code, enrollment.factorId);
        if (!err) await refresh();
        return err;
      },
      () => setCode("")
    );
  };

  const secret = enrollment?.secret ?? "";
  return (
    <AuthCard onSubmit={submit}>
      <h2>{c.title}</h2>
      <p>{c.body}</p>
      {error && <ErrorLine code={error} />}
      {enrollment?.qr ? (
        <div className="c-qr real" role="img" aria-label={c.qrLabel}>
          {/* Supabase's generated SVG QR (an authenticator secret), not a photo. */}
          <img src={enrollment.qr} alt="" />
        </div>
      ) : (
        <QrPlaceholder />
      )}
      <div className="c-link">
        <span>{secret.replace(/(.{4})(?=.)/g, "$1 ")}</span>
        <button type="button" aria-label={c.copySecret} disabled={!secret} onClick={() => void navigator.clipboard.writeText(secret)}>
          <Icon name="copy" />
        </button>
      </div>
      <Field
        label={c.code}
        inputMode="numeric"
        autoComplete="one-time-code"
        autoFocus
        value={code}
        onChange={(e) => setCode(digits(e.target.value))}
      />
      <Button type="submit" variant="pri" disabled={busy || !enrollment || code.length !== 6}>
        {c.submit}
      </Button>
    </AuthCard>
  );
}

function Deactivated() {
  const { signOut } = useSession();
  const c = authCopy.deactivated;
  return (
    <AuthCard>
      <h2>{c.title}</h2>
      <p>{c.body}</p>
      <Button variant="sec" onClick={() => void signOut()}>
        {c.back}
      </Button>
    </AuthCard>
  );
}

/** The session could not be checked while signed in: retry in place, keep the URL, never the login form. */
export function SessionError() {
  const { refresh } = useSession();
  const c = authCopy.sessionError;
  return (
    <AuthCard>
      <h2>{c.title}</h2>
      <p>{c.body}</p>
      <Button variant="pri" icon="refresh" onClick={() => void refresh()}>
        {c.retry}
      </Button>
    </AuthCard>
  );
}

/** The invite link could not give a session: expired or used (ask for a new one), or a transient failure (retry). */
function LinkError({ code }: { code: AuthError }) {
  const navigate = useNavigate();
  if (code === "invalid_link") {
    const c = authCopy.invalidLink;
    return (
      <AuthCard>
        <h2>{c.title}</h2>
        <p>{c.body}</p>
        <Button variant="sec" onClick={() => navigate("/login", { replace: true })}>
          {c.back}
        </Button>
      </AuthCard>
    );
  }
  return (
    <AuthCard>
      <h2>{authCopy.sessionError.title}</h2>
      <ErrorLine code={code} />
      {/* The tokens are still in the URL, so a reload retries the pickup. */}
      <Button variant="pri" icon="refresh" onClick={() => location.reload()}>
        {authCopy.sessionError.retry}
      </Button>
    </AuthCard>
  );
}

const MIN_PASSWORD = 12;

/**
 * `/login/set-password`, where bootstrap-staff's invite link lands: take the link's session,
 * set a password, then the normal flow (2FA enrolment). Only an unenrolled staff session sees
 * the form; any other state goes back through `/login`, which signs out a non-staff account.
 */
export function SetPasswordRoute() {
  const { api, state, refresh } = useSession();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const c = authCopy.setPassword;
  const [link, setLink] = useState<AuthError | "ok" | null>(null);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [done, setDone] = useState(false);
  const { busy, error, run } = useAction();
  // One pickup per mount (StrictMode re-runs the effect): the link's tokens are single use.
  const pickup = useRef<Promise<AuthError | null> | null>(null);

  useEffect(() => {
    let live = true;
    pickup.current ??= api.linkSession(window.location.href).catch(() => "network" as const);
    void pickup.current.then(async (err) => {
      if (!live) return;
      // Tokens out of the address bar and history; a transient failure keeps them for the retry.
      if (err !== "network" && err !== "rate_limited") navigate(pathname, { replace: true });
      if (!err) await refresh();
      if (live) setLink(err ?? "ok");
    });
    return () => {
      live = false;
    };
  }, [api, navigate, pathname, refresh]);

  const mismatch = confirm !== "" && confirm.length >= password.length && confirm !== password;
  const valid = password.length >= MIN_PASSWORD && confirm === password;

  if (!state || !link) return null;
  if (link !== "ok") return <LinkError code={link} />;
  if (state.step === "error") return <SessionError />;
  if (done || state.step !== "enroll") return <Navigate to="/login" replace />;

  const submit = () => {
    if (!valid) return;
    return run(async () => {
      const err = await api.setPassword(password);
      if (err === "invalid_link") setLink(err);
      else if (!err) {
        await refresh();
        setDone(true);
      }
      return err;
    });
  };

  return (
    <AuthCard onSubmit={submit}>
      <h2>{c.title}</h2>
      <p>{c.body}</p>
      {error && <ErrorLine code={error} />}
      <Field
        label={c.password}
        type="password"
        autoComplete="new-password"
        autoFocus
        hint={c.rule}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      <Field
        label={c.confirm}
        type="password"
        autoComplete="new-password"
        aria-invalid={mismatch}
        hint={mismatch ? c.mismatch : undefined}
        value={confirm}
        onChange={(e) => setConfirm(e.target.value)}
      />
      <Button type="submit" variant="pri" disabled={busy || !valid}>
        {c.submit}
      </Button>
    </AuthCard>
  );
}

const SCREENS = { login: Login, not_staff: Login, mfa: Mfa, enroll: Enroll, deactivated: Deactivated } as const;

/** `/login/*`: shows the screen for the current step and keeps the URL in step with it. */
export function AuthRoute() {
  const { state } = useSession();
  const location = useLocation();
  if (!state) return null;
  if (state.step === "error") return <SessionError />;
  const from = (location.state as { from?: unknown } | null)?.from;
  if (state.step === "ready") return state.me ? <Navigate to={returnPath(state.me, from)} replace /> : null;
  const path = AUTH_PATH[state.step];
  // Carry the deep link along login -> mfa/enroll.
  if (location.pathname !== path) return <Navigate to={path} replace state={location.state} />;
  const Screen = SCREENS[state.step];
  return <Screen />;
}
